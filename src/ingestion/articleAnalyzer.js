import OpenAI from "openai";
import { v4 as uuidv4 } from "uuid";
import { LLM, isReasoningModel } from "../utils/config.js";
import { query } from "../graph/graphClient.js";

let openai = null;

function getOpenAI() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || apiKey === "sk-your-key-here") return null;
  if (openai) return openai;
  openai = new OpenAI({ apiKey });
  return openai;
}

const MAX_ARTICLE_CHARS = 3000;

const IMPACT_CATEGORIES = {
  credit_deterioration: "Credit Risk RWA / Expected Credit Loss",
  sector_stress: "Sectoral Concentration / Pillar 2 Supervisory Review",
  liquidity_pressure: "Liquidity Coverage Ratio / Net Stable Funding Ratio",
  capital_buffer_pressure: "Capital Buffers / CET1",
};

const KEYWORD_RULES = [
  {
    category: "credit_deterioration",
    keywords: ["default", "restructuring", "downgrade", "liquidity", "payment delay", "refinancing", "distress"],
  },
  {
    category: "sector_stress",
    keywords: ["sector", "downturn", "slowdown", "construction", "commodity", "supply chain"],
  },
  {
    category: "liquidity_pressure",
    keywords: ["cash flow", "liquidity", "refinancing", "funding", "working capital"],
  },
  {
    category: "capital_buffer_pressure",
    keywords: ["loss", "impairment", "write-down", "capital", "provision"],
  },
];

function normalizeName(name = "") {
  return name.trim().toLowerCase();
}

function normalizeTargetType(type = "") {
  const normalized = type.trim().toLowerCase();
  return ["borrower", "person", "company"].includes(normalized) ? normalized : "";
}

function findBorrowerMatchByName(knownBorrowers, name) {
  const normalized = normalizeName(name);
  return knownBorrowers.find((borrower) => normalizeName(borrower.name) === normalized) || null;
}

function dedupeParticipants(participants = []) {
  return [
    ...new Map(
      participants
        .filter((participant) => participant?.type && participant?.name)
        .map((participant) => [`${participant.type}:${normalizeName(participant.name)}`, participant])
    ).values(),
  ];
}

function inferParticipantType(name, matchedBorrowers, persons, companies) {
  const normalized = normalizeName(name);
  if (!normalized) return "";
  if (matchedBorrowers.some((borrower) => normalizeName(borrower.borrower_name) === normalized)) return "borrower";
  if (persons.some((person) => normalizeName(person.name) === normalized)) return "person";
  if (companies.some((company) => normalizeName(company.name) === normalized)) return "company";
  return "";
}

function normalizeParticipant(participant, matchedBorrowers, persons, companies) {
  const name = (participant?.name || participant || "").trim();
  if (!name) return null;

  const inferredType = normalizeTargetType(participant?.type || "") || inferParticipantType(name, matchedBorrowers, persons, companies);
  if (!inferredType) return null;

  if (inferredType === "borrower") {
    const borrower = matchedBorrowers.find((row) => normalizeName(row.borrower_name) === normalizeName(name));
    return {
      type: "borrower",
      name: borrower?.borrower_name || name,
      role: (participant?.role || "subject").trim() || "subject",
      borrower_id: borrower?.borrower_id || null,
    };
  }

  return {
    type: inferredType,
    name,
    role: (participant?.role || "subject").trim() || "subject",
  };
}

function buildFallbackParticipantsForImpact(impact, matchedBorrowers, persons, companies) {
  if (impact?.entity) {
    const participant = normalizeParticipant({ name: impact.entity }, matchedBorrowers, persons, companies);
    if (participant) return [participant];
  }

  return dedupeParticipants(
    matchedBorrowers.map((borrower) => ({
      type: "borrower",
      name: borrower.borrower_name,
      role: "subject",
      borrower_id: borrower.borrower_id,
    }))
  );
}

function buildActions(rawActions, rawImpacts, matchedBorrowers, persons, companies) {
  const actions = Array.isArray(rawActions) ? rawActions : [];
  if (actions.length > 0) {
    return actions
      .map((action, index) => {
        const participants = dedupeParticipants(
          (Array.isArray(action.participants) ? action.participants : [])
            .map((participant) => normalizeParticipant(participant, matchedBorrowers, persons, companies))
            .filter(Boolean)
        );
        if (participants.length === 0) return null;

        return {
          action_key: (action.action_key || `action_${index + 1}`).trim(),
          summary: (action.summary || action.trigger_text || `Action ${index + 1}`).trim(),
          trigger_text: (action.trigger_text || "").trim(),
          date_reference: (action.date_reference || "").trim(),
          participants,
        };
      })
      .filter(Boolean);
  }

  const impacts = Array.isArray(rawImpacts) ? rawImpacts : [];
  return impacts
    .map((impact, index) => {
      const participants = buildFallbackParticipantsForImpact(impact, matchedBorrowers, persons, companies);
      if (participants.length === 0) return null;

      return {
        action_key: `action_${index + 1}`,
        summary: (impact.trigger_text || impact.rationale || `Article action ${index + 1}`).trim(),
        trigger_text: (impact.trigger_text || "").trim(),
        date_reference: "",
        participants,
      };
    })
    .filter(Boolean);
}

function buildAffectedTargets(rawTargets, impact, actionParticipants, matchedBorrowers, persons, companies) {
  const explicitTargets = Array.isArray(rawTargets) ? rawTargets : [];
  if (explicitTargets.length > 0) {
    return dedupeParticipants(
      explicitTargets
        .map((target) => normalizeParticipant(target, matchedBorrowers, persons, companies))
        .filter(Boolean)
    );
  }

  if (impact?.entity) {
    const participant = normalizeParticipant({ name: impact.entity }, matchedBorrowers, persons, companies);
    if (participant) return [participant];
  }

  return actionParticipants;
}

const SYSTEM_PROMPT = `You are a financial news analyst for a multi-bank supervisory intelligence platform (Basel II/III framework).

Analyze the article and return a JSON object with exactly these keys:

1. "entities" — Array of borrowers from the KNOWN BORROWERS list that are explicitly mentioned or clearly referenced in the article. Each entry: { "borrower_name": string, "confidence": number 0-1 }. Only include borrowers you are confident about (>= 0.7). Do NOT invent entities not in the known list.

2. "sentiment" — Object with:
   - "score": number from -1.0 (very negative for credit risk) to +1.0 (very positive / credit-supportive). Score reflects credit-risk implications, not general tone.
   - "rationale": one-sentence explanation

3. "actions" — Array of dated real-world actions or developments described by the article. A single action may involve multiple targets. Each entry:
  - "action_key": short stable key unique within this article, e.g. "action_1"
  - "summary": concise description of the action or development
  - "participants": array of targets participating in the action. Each participant:
    - "type": one of "borrower", "person", "company"
    - "name": exact name as written in the article, or borrower_name from "entities"
    - "role": short role label such as "joint_venture_partner", "acquirer", "target", "creditor", "debtor", "subject", "appointed_executive"
  - "trigger_text": the exact sentence or phrase from the article (max 150 chars) that supports the action. Quote it directly.
  - "date_reference": the exact timing phrase from the article for this action if present, e.g. "on Tuesday", "effective April 1", "in 2026". Use "" if not explicit.

4. "impacts" — Array of impact assessments. Each impact must be caused by one action from "actions". Each entry:
  - "action_key": the action_key from "actions"
   - "category": one of "credit_deterioration", "sector_stress", "liquidity_pressure", "capital_buffer_pressure"
   - "severity": "low", "medium", or "high"
   - "rationale": one-sentence explanation of the credit risk implication
   - "trigger_text": the exact sentence or phrase from the article (max 150 chars) that triggered this assessment. Quote it directly.
  - "affected_targets": optional array of targets affected by this impact. Each target uses the same shape as an action participant. Omit or use [] if the impact applies to all participants in the linked action.

5. "persons" — Array of named individuals explicitly mentioned in the article. Each entry:
   - "name": full name as written in the article
   - "role": their title or position (e.g. "CEO", "Finance Minister", "Independent Director"). Use "Unknown" if not stated.
   - "context": one short phrase describing their relationship to the news (e.g. "appointed as CEO of Sapura Energy", "warned of sector downturn")

6. "companies" — Array of company or organisation names mentioned in the article that are NOT already in the KNOWN BORROWERS list. Each entry:
   - "name": company name as written in the article
   - "role": their role in the news (e.g. "acquirer", "creditor", "regulator", "counterparty", "subject")
   - "context": one short phrase describing their involvement (e.g. "extended a bridging loan to the borrower", "issued a credit downgrade")

Rules:
- This is a news article, so date matters. Capture timing in action.date_reference whenever the article states it explicitly.
- The article is provenance only, not a target.
- Prefer one shared action with multiple participants over duplicating the same action for each participant.
- Do not return actions with zero participants.
- Return empty arrays for "actions", "impacts", "persons", and "companies" if none are found. Do not include government bodies or generic industry terms.
`;

/**
 * Run unified LLM analysis on an article: entity extraction, sentiment, impact classification.
 *
 * @param {string} text - Full article text (title + body)
 * @param {Array<{id: string, name: string, sector_id: string}>} knownBorrowers - From graph
 * @returns {{ entities, sentiment, impacts }}
 */
async function llmAnalyze(text, knownBorrowers) {
  const client = getOpenAI();
  if (!client) return null;

  const truncated = text.slice(0, MAX_ARTICLE_CHARS);
  const borrowerList = knownBorrowers.map((b) => `- ${b.name} (sector: ${b.sector_id})`).join("\n");

  const response = await client.chat.completions.create({
    model: LLM.model,
    ...(!isReasoningModel() && { temperature: 0 }),
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: `## Known Borrowers\n${borrowerList || "None loaded."}\n\n## Article\n${truncated}`,
      },
    ],
  });

  try {
    return JSON.parse(response.choices[0].message.content);
  } catch {
    return null;
  }
}

/**
 * Deterministic fallback when no OpenAI key is available.
 */
function fallbackAnalyze(text, knownBorrowers) {
  const textLower = text.toLowerCase();

  // Entity extraction: substring matching with length guard
  const entities = knownBorrowers
    .filter((b) => b.name.length >= 5 && textLower.includes(b.name.toLowerCase()))
    .map((b) => ({ borrower_name: b.name, confidence: 0.7 }));

  // Sentiment: default negative
  const sentiment = { score: -0.5, rationale: "Default fallback — no LLM available" };

  const actions = entities.length
    ? [
        {
          action_key: "action_1",
          summary: "News event involving mentioned borrowers",
          participants: entities.map((entity) => ({ type: "borrower", name: entity.borrower_name, role: "subject" })),
          trigger_text: "",
          date_reference: "",
        },
      ]
    : [];

  // Impact: keyword matching
  const impacts = KEYWORD_RULES
    .filter((rule) => rule.keywords.some((kw) => textLower.includes(kw)))
    .map((rule) => ({
      action_key: actions[0]?.action_key || "",
      category: rule.category,
      severity: entities.length > 1 ? "high" : "medium",
      rationale: "Keyword-based detection (fallback)",
      trigger_text: "",
      affected_targets: actions[0]?.participants || [],
    }));

  if (impacts.length === 0 && entities.length > 0) {
    impacts.push({
      action_key: actions[0]?.action_key || "",
      category: "credit_deterioration",
      severity: "medium",
      rationale: "Borrower mentioned in negative context (fallback)",
      trigger_text: "",
      affected_targets: actions[0]?.participants || [],
    });
  }

  return { entities, sentiment, actions, impacts, persons: [], companies: [] };
}

/**
 * Analyze an article: extract entities, compute sentiment, classify impacts, extract named persons and companies.
 * Uses a single LLM call for efficiency, with deterministic fallback.
 *
 * @param {string} text - Article text (title + body)
 * @returns {{ sentiment, actions, impacts, matchedBorrowers, persons, companies }}
 */
export async function analyzeArticle(text) {
  // Fetch known borrowers from graph
  const knownBorrowers = await query(
    `MATCH (b:Borrower)
     RETURN b.borrower_id AS id, b.borrower_name AS name, b.sector_id AS sector_id`
  );

  // Run LLM or fallback
  const analysis = (await llmAnalyze(text, knownBorrowers)) || fallbackAnalyze(text, knownBorrowers);
  const persons = Array.isArray(analysis.persons) ? analysis.persons : [];
  const companies = Array.isArray(analysis.companies) ? analysis.companies : [];

  // Map LLM entity names back to graph records
  const matchedBorrowers = [];
  for (const entity of analysis.entities) {
    if (entity.confidence < 0.7) continue;
    const match = findBorrowerMatchByName(knownBorrowers, entity.borrower_name);
    if (match) {
      matchedBorrowers.push({
        borrower_id: match.id,
        borrower_name: match.name,
        sector_id: match.sector_id,
        confidence: entity.confidence,
      });
    }
  }

  const actions = buildActions(analysis.actions, analysis.impacts, matchedBorrowers, persons, companies);
  const actionsByKey = new Map(actions.map((action) => [action.action_key, action]));

  // Map impact categories to full impact objects, resolving linked actions and affected targets.
  const impacts = (Array.isArray(analysis.impacts) ? analysis.impacts : []).map((imp, index) => {
    const actionKey = (imp.action_key || (!analysis.actions?.length ? `action_${index + 1}` : actions[0]?.action_key) || "").trim();
    const actionParticipants = actionsByKey.get(actionKey)?.participants || [];
    const affectedTargets = buildAffectedTargets(
      imp.affected_targets,
      imp,
      actionParticipants,
      matchedBorrowers,
      persons,
      companies
    );
    return {
      impact_id: `impact-${uuidv4().slice(0, 8)}-${index}`,
      action_key: actionKey,
      title: `${imp.category.replace(/_/g, " ")} assessment`,
      category: imp.category,
      severity: imp.severity,
      basel_lens: IMPACT_CATEGORIES[imp.category] || "Credit Risk RWA / Pillar 2",
      rationale: imp.rationale,
      trigger_text: imp.trigger_text || "",
      trigger_entity: affectedTargets[0]?.name || "",
      trigger_borrower_id: affectedTargets[0]?.borrower_id || null,
      affected_targets: affectedTargets,
    };
  });

  return {
    matchedBorrowers,
    sentiment: analysis.sentiment,
    actions,
    impacts,
    persons,
    companies,
  };
}
