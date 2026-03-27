import OpenAI from "openai";
import { LLM, isReasoningModel, slugify } from "../utils/config.js";
import { canonicalizeEntityName, getEntityAliases, namesReferToSameEntity, textMentionsEntityAlias } from "../utils/entityAliases.js";
import { query } from "../graph/graphClient.js";

let openai = null;

function getOpenAI() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || apiKey === "sk-your-key-here") return null;
  if (openai) return openai;
  openai = new OpenAI({ apiKey });
  return openai;
}

const MAX_ARTICLE_CHARS = 4000;

const EVENT_TYPES = [
  "capital_status",
  "asset_quality",
  "credit_growth",
  "regulatory_action",
  "m_and_a",
  "rating_change",
  "management_change",
  "partnership_update",
  "personnel_update",
  "subsidiary_update",
  "market_signal",
  "other",
];

const SYSTEM_PROMPT = `You are a financial intelligence extraction engine for a supervisory risk platform.

Analyze the article and return a JSON object with exactly these keys:

1. "entities": array of explicit entities mentioned in the article. Each item:
- "name": string
- "type": "organization" or "person"
- "role": for organizations use one of "bank", "regulator", "company". For persons, use their job title or "person".
- "sector": short sector label if clear, else ""
- "country": country if explicit, else ""
- "context": short phrase explaining why this entity matters
- "affiliations": (persons only) array of {"company": exact organization name from "entities", "role": job title at that company}. Empty array for organizations or if affiliation is unknown. One person can have multiple affiliations.

2. "events": array of atomic facts. Each item:
- "type": one of ${EVENT_TYPES.join(", ")}
- "actor": exact entity name from "entities" that is the primary actor
- "related_entities": array of exact entity names from "entities" participating in or affected by the event
- "summary": concise fact statement
- "time": explicit time in YYYY-MM if present, else ""
- "metrics": object with numeric facts only, e.g. {"rwcr": 15.2, "npl_ratio": 2.1}. Use {} if none.

3. "sentiment": object:
- "score": number from -1.0 to 1.0 for supervisory credit/risk interpretation
- "rationale": one sentence

Rules:
- Events must be atomic and metric-driven when possible.
- Prefer fewer precise events over many vague ones.
- Do not invent entities or metrics.
- Use YYYY-MM for event.time when the article provides a month reference. Otherwise use "".
- If the article mentions a bank and a borrower/company in an exposure-relevant fact, include both in related_entities.
- Return empty arrays if none found.`;

function normalizeName(name = "") {
  return canonicalizeEntityName(name).trim().toLowerCase();
}

function buildEntityId(entity) {
  const canonicalName = canonicalizeEntityName(entity.name);
  if (entity.type === "person") {
    return `person-${slugify(canonicalName)}`;
  }
  return `org-${slugify(canonicalName)}`;
}

function normalizeOrganizationRole(role = "") {
  const normalized = role.trim().toLowerCase();
  if (["bank", "regulator", "company"].includes(normalized)) return normalized;
  return "company";
}

function normalizeEntity(rawEntity) {
  const name = canonicalizeEntityName(String(rawEntity?.name || "").trim());
  if (!name) return null;

  const type = String(rawEntity?.type || "organization").trim().toLowerCase() === "person" ? "person" : "organization";
  const role = type === "person" ? String(rawEntity?.role || "person").trim() || "person" : normalizeOrganizationRole(rawEntity?.role);

  const affiliations = type === "person" && Array.isArray(rawEntity?.affiliations)
    ? rawEntity.affiliations.filter((a) => a?.company).map((a) => ({ company: String(a.company).trim(), role: String(a.role || "").trim() }))
    : [];

  return {
    id: buildEntityId({ name, type }),
    name,
    type,
    role,
    sector: String(rawEntity?.sector || "").trim(),
    country: String(rawEntity?.country || "").trim(),
    context: String(rawEntity?.context || "").trim(),
    affiliations,
  };
}

function normalizeEventType(type = "") {
  const normalized = String(type || "other").trim().toLowerCase();
  return EVENT_TYPES.includes(normalized) ? normalized : "other";
}

function normalizeMetrics(metrics) {
  if (!metrics || typeof metrics !== "object" || Array.isArray(metrics)) return {};

  return Object.fromEntries(
    Object.entries(metrics)
      .map(([key, value]) => [String(key).trim(), Number(value)])
      .filter(([key, value]) => key && Number.isFinite(value))
  );
}

function resolveEventActor(rawActor, entities) {
  const normalizedActor = normalizeName(rawActor);
  if (!normalizedActor) return "";
  return entities.find((entity) => namesReferToSameEntity(entity.name, normalizedActor))?.id || "";
}

function resolveRelatedEntityIds(rawRelated, entities, actorId) {
  const ids = new Set();
  if (actorId) ids.add(actorId);

  for (const name of Array.isArray(rawRelated) ? rawRelated : []) {
    const normalized = normalizeName(name);
    const match = entities.find((entity) => namesReferToSameEntity(entity.name, normalized));
    if (match) ids.add(match.id);
  }

  return [...ids];
}

function normalizeEvent(rawEvent, entities, index) {
  const summary = String(rawEvent?.summary || "").trim();
  if (!summary) return null;

  const actorId = resolveEventActor(rawEvent?.actor, entities);
  const relatedEntityIds = resolveRelatedEntityIds(rawEvent?.related_entities, entities, actorId);

  return {
    id: `evt-${normalizeEventType(rawEvent?.type)}-${index + 1}`,
    type: normalizeEventType(rawEvent?.type),
    actor: actorId,
    actor_name: String(rawEvent?.actor || "").trim(),
    related_entity_ids: relatedEntityIds,
    summary,
    time: String(rawEvent?.time || "").trim(),
    metrics: normalizeMetrics(rawEvent?.metrics),
  };
}

function dedupeEntities(entities) {
  return [...new Map(entities.filter(Boolean).map((entity) => [entity.id, entity])).values()];
}

function dedupeEvents(events) {
  return [...new Map(events.filter(Boolean).map((event) => [`${event.type}:${event.summary}:${event.actor}`, event])).values()];
}

function toLegacyMatchedEntities(entities) {
  return entities
    .filter((entity) => entity.type === "organization" && entity.role !== "bank")
    .map((entity) => ({
      borrower_id: entity.id,
      borrower_name: entity.name,
      sector_id: entity.sector ? `sector-${slugify(entity.sector)}` : "",
      confidence: 0.9,
    }));
}

async function loadKnownEntities() {
  const rows = await query(
    `MATCH (e:Entity)
     RETURN e.id AS id, e.name AS name, e.type AS type, e.role AS role, e.sector AS sector
     ORDER BY e.name ASC`
  );

  return rows.map((row) => ({
    id: row.id,
    name: canonicalizeEntityName(row.name),
    type: row.type,
    role: row.role,
    sector: row.sector || "",
    aliases: getEntityAliases(row.name),
  }));
}

async function llmAnalyze(text, knownEntities) {
  const client = getOpenAI();
  if (!client) return null;

  const truncated = text.slice(0, MAX_ARTICLE_CHARS);
  const entityList = knownEntities
    .slice(0, 200)
    .map((entity) => `- ${entity.name} (${entity.role}${entity.sector ? `, sector: ${entity.sector}` : ""}${entity.aliases?.length ? `, aliases: ${entity.aliases.join(" / ")}` : ""})`)
    .join("\n");

  const response = await client.chat.completions.create({
    model: LLM.model,
    ...(!isReasoningModel() && { temperature: 0 }),
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: `## Known Entities\n${entityList || "None loaded."}\n\nUse the canonical entity name exactly as listed above when an alias appears in the article, for example BNM should resolve to Bank Negara Malaysia.\n\n## Article\n${truncated}`,
      },
    ],
  });

  try {
    return JSON.parse(response.choices[0].message.content);
  } catch {
    return null;
  }
}

function fallbackAnalyze(text, knownEntities) {
  const matchedKnown = knownEntities
    .filter((entity) => entity.name.length >= 3 && textMentionsEntityAlias(text, entity.name))
    .slice(0, 8)
    .map((entity) => ({
      name: entity.name,
      type: entity.type || "organization",
      role: entity.role || "company",
      sector: entity.sector || "",
      country: "",
      context: "Matched by deterministic substring fallback",
    }));

  const sentiment = { score: -0.4, rationale: "Fallback extraction without LLM." };
  const primaryActor = matchedKnown[0]?.name || "";

  return {
    entities: matchedKnown,
    events: primaryActor
      ? [
          {
            type: "market_signal",
            actor: primaryActor,
            related_entities: matchedKnown.map((entity) => entity.name),
            summary: `Article mentions ${matchedKnown.map((entity) => entity.name).join(", ")}`,
            time: "",
            metrics: {},
          },
        ]
      : [],
    sentiment,
  };
}

export async function analyzeArticle(text) {
  const knownEntities = await loadKnownEntities();
  const rawAnalysis = (await llmAnalyze(text, knownEntities)) || fallbackAnalyze(text, knownEntities);

  const entities = dedupeEntities((Array.isArray(rawAnalysis.entities) ? rawAnalysis.entities : []).map(normalizeEntity));
  const events = dedupeEvents((Array.isArray(rawAnalysis.events) ? rawAnalysis.events : []).map((event, index) => normalizeEvent(event, entities, index)));

  return {
    article: {
      summary: text.slice(0, 240),
    },
    entities,
    events,
    sentiment: rawAnalysis.sentiment || { score: -0.4, rationale: "No sentiment provided." },
    matchedBorrowers: toLegacyMatchedEntities(entities),
    persons: entities.filter((entity) => entity.type === "person").map((entity) => ({ name: entity.name, role: entity.role, context: entity.context })),
    companies: entities.filter((entity) => entity.type === "organization" && entity.role !== "bank").map((entity) => ({ name: entity.name, role: entity.role, context: entity.context })),
  };
}