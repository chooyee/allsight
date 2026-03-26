import { v4 as uuidv4 } from "uuid";
import fs from "fs";
import path from "path";
import * as lancedb from "@lancedb/lancedb";
import { PATHS, EMBEDDING, RISK } from "../utils/config.js";
import { query, initGraph } from "../graph/graphClient.js";
import { embed } from "./embeddingClient.js";
import { extractEntities, getLastAnalysis } from "./entityExtractor.js";
import {
  buildArticleCompanyId,
  buildArticlePersonId,
  findExposedBanks,
  recordArticleEntities,
} from "../graph/graphQueries.js";
import { assessArticleImpacts } from "./impactAnalyzer.js";

// ── LLM debug logger ──
const LLM_LOG_DIR = path.join(PATHS.root, "log");
function llmLog(eventId, label, data) {
  const date = new Date().toISOString().slice(0, 10);
  const filePath = path.join(LLM_LOG_DIR, `llm_log_${date}.log`);
  if (!fs.existsSync(LLM_LOG_DIR)) fs.mkdirSync(LLM_LOG_DIR, { recursive: true });
  const line = `${new Date().toISOString()} [${eventId}] [${label}]\n${JSON.stringify(data, null, 2)}\n\n`;
  fs.appendFileSync(filePath, line, "utf-8");
}

let lanceConnection = null;
let newsTable = null;


function normalizeEntityName(name) {
  return (name || "").trim().toLowerCase();
}

function slugifyValue(value = "") {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
}

function dedupeParticipants(participants = []) {
  return [
    ...new Map(
      participants
        .filter((participant) => participant?.type && participant?.name)
        .map((participant) => [`${participant.type}:${normalizeEntityName(participant.name)}`, participant])
    ).values(),
  ];
}

function resolveParticipantReference(participant, eventId, matchedBorrowers, persons, companies) {
  const type = (participant?.type || "").trim().toLowerCase();
  const name = (participant?.name || "").trim();
  if (!type || !name) return null;

  if (type === "borrower") {
    const borrower = participant.borrower_id
      ? matchedBorrowers.find((row) => row.borrower_id === participant.borrower_id)
      : matchedBorrowers.find((row) => normalizeEntityName(row.borrower_name) === normalizeEntityName(name));
    if (!borrower) return null;
    return {
      type: "borrower",
      id: borrower.borrower_id,
      name: borrower.borrower_name,
    };
  }

  if (type === "person") {
    const person = persons.find((row) => normalizeEntityName(row.name) === normalizeEntityName(name));
    if (!person) return null;
    return {
      type: "person",
      id: buildArticlePersonId(eventId, person.name),
      name: person.name,
    };
  }

  if (type === "company") {
    const company = companies.find((row) => normalizeEntityName(row.name) === normalizeEntityName(name));
    if (!company) return null;
    return {
      type: "company",
      id: buildArticleCompanyId(eventId, company.name),
      name: company.name,
    };
  }

  return null;
}

function buildNodeEntityMeta(participants, fallbackName) {
  if (participants.length === 1) {
    return {
      entityType: participants[0].type,
      entityName: participants[0].name,
    };
  }

  const uniqueTypes = [...new Set(participants.map((participant) => participant.type))];
  const entityType = uniqueTypes.length === 1 ? `${uniqueTypes[0]}_group` : "shared";
  const entityName = participants.map((participant) => participant.name).join(" / ").slice(0, 180) || fallbackName;
  return { entityType, entityName: entityName || fallbackName };
}

function buildActionSummary(action, articleTitle) {
  const summary = action.summary || action.trigger_text || articleTitle;
  return action.date_reference ? `${summary} (${action.date_reference})` : summary;
}

function buildConsequenceSummary(impact) {
  return `Potential ${impact.basel_lens || impact.category} consequence: ${impact.rationale}`;
}

async function createArticleAction({
  actionId,
  actionDate,
  sourceEventId,
  entityType,
  entityName,
  summary,
  dateReference,
  triggerText,
}) {
  await query(
    `MERGE (a:ArticleAction {action_id: $actionId})
     SET a.action_date = $actionDate,
         a.source_event_id = $sourceEventId,
         a.entity_type = $entityType,
         a.entity_name = $entityName,
         a.summary = $summary,
         a.date_reference = $dateReference,
         a.trigger_text = $triggerText,
         a.created_at = $createdAt`,
    { actionId, actionDate, sourceEventId, entityType, entityName, summary, dateReference, triggerText, createdAt: new Date().toISOString() }
  );
}

async function createArticleRiskSignal({
  signalId,
  signalDate,
  sourceEventId,
  entityType,
  entityName,
  category,
  severity,
  rationale,
  triggerText,
}) {
  await query(
    `MERGE (s:ArticleRiskSignal {signal_id: $signalId})
     SET s.signal_date = $signalDate,
         s.source_event_id = $sourceEventId,
         s.entity_type = $entityType,
         s.entity_name = $entityName,
         s.category = $category,
         s.severity = $severity,
         s.rationale = $rationale,
         s.trigger_text = $triggerText,
         s.created_at = $createdAt`,
    {
      signalId,
      signalDate,
      sourceEventId,
      entityType,
      entityName,
      category,
      severity,
      rationale,
      triggerText,
      createdAt: new Date().toISOString(),
    }
  );
}

async function createArticleConsequence(impact, consequenceDate, sourceEventId) {
  const consequenceId = `cons-${impact.impact_id}`;
  await query(
    `MERGE (c:ArticleConsequence {consequence_id: $consequenceId})
     SET c.consequence_date = $consequenceDate,
         c.source_event_id = $sourceEventId,
         c.summary = $summary,
         c.severity = $severity,
         c.category = $category,
         c.created_at = $createdAt`,
    {
      consequenceId,
      consequenceDate,
      sourceEventId,
      summary: buildConsequenceSummary(impact),
      severity: impact.severity,
      category: impact.category,
      createdAt: new Date().toISOString(),
    }
  );

  await query(
    `MATCH (i:ImpactAssessment {impact_id: $impactId}),
           (c:ArticleConsequence {consequence_id: $consequenceId})
     MERGE (i)-[:LEADS_TO_CONSEQUENCE]->(c)`,
    { impactId: impact.impact_id, consequenceId }
  );

  return consequenceId;
}

async function linkParticipantsToAction({ actionId, eventId, participants, matchedBorrowers, persons, companies }) {
  let linked = false;

  for (const participant of dedupeParticipants(participants)) {
    const resolved = resolveParticipantReference(participant, eventId, matchedBorrowers, persons, companies);
    if (!resolved) {
      llmLog(eventId, "PARTICIPANT_UNRESOLVED", {
        actionId,
        participant,
        availableBorrowers: matchedBorrowers.map((b) => b.borrower_name),
        availablePersons: persons.map((p) => p.name),
        availableCompanies: companies.map((c) => c.name),
      });
      continue;
    }
    llmLog(eventId, "PARTICIPANT_LINKED", { actionId, participant, resolved });

    if (resolved.type === "borrower") {
      await query(
        `MATCH (b:Borrower {borrower_id: $borrowerId}),
               (a:ArticleAction {action_id: $actionId})
         MERGE (b)-[:HAS_ACTION_BORROWER]->(a)`,
        { borrowerId: resolved.id, actionId }
      );
      linked = true;
      continue;
    }

    if (resolved.type === "person") {
      await query(
        `MATCH (p:ArticlePerson {person_id: $personId}),
               (a:ArticleAction {action_id: $actionId})
         MERGE (p)-[:HAS_ACTION_PERSON]->(a)`,
        { personId: resolved.id, actionId }
      );
      linked = true;
      continue;
    }

    if (resolved.type === "company") {
      await query(
        `MATCH (c:ArticleCompany {company_id: $companyId}),
               (a:ArticleAction {action_id: $actionId})
         MERGE (c)-[:HAS_ACTION_COMPANY]->(a)`,
        { companyId: resolved.id, actionId }
      );
      linked = true;
    }
  }

  return linked;
}

async function linkParticipantsToRisk({ signalId, eventId, participants, matchedBorrowers, persons, companies }) {
  let linked = false;

  for (const participant of dedupeParticipants(participants)) {
    const resolved = resolveParticipantReference(participant, eventId, matchedBorrowers, persons, companies);
    if (!resolved) continue;

    if (resolved.type === "borrower") {
      await query(
        `MATCH (b:Borrower {borrower_id: $borrowerId}),
               (s:ArticleRiskSignal {signal_id: $signalId})
         MERGE (b)-[:HAS_RISK_SIGNAL_BORROWER]->(s)`,
        { borrowerId: resolved.id, signalId }
      );
      linked = true;
      continue;
    }

    if (resolved.type === "person") {
      await query(
        `MATCH (p:ArticlePerson {person_id: $personId}),
               (s:ArticleRiskSignal {signal_id: $signalId})
         MERGE (p)-[:HAS_RISK_SIGNAL_PERSON]->(s)`,
        { personId: resolved.id, signalId }
      );
      linked = true;
      continue;
    }

    if (resolved.type === "company") {
      await query(
        `MATCH (c:ArticleCompany {company_id: $companyId}),
               (s:ArticleRiskSignal {signal_id: $signalId})
         MERGE (c)-[:HAS_RISK_SIGNAL_COMPANY]->(s)`,
        { companyId: resolved.id, signalId }
      );
      linked = true;
    }
  }

  return linked;
}

async function linkImpactToParticipants({ impactId, eventId, participants, matchedBorrowers, persons, companies }) {
  for (const participant of dedupeParticipants(participants)) {
    const resolved = resolveParticipantReference(participant, eventId, matchedBorrowers, persons, companies);
    if (!resolved) continue;

    if (resolved.type === "borrower") {
      await query(
        `MATCH (i:ImpactAssessment {impact_id: $impactId}),
               (b:Borrower {borrower_id: $borrowerId})
         MERGE (i)-[:IMPACTS_BORROWER]->(b)`,
        { impactId, borrowerId: resolved.id }
      );
      continue;
    }

    if (resolved.type === "person") {
      await query(
        `MATCH (i:ImpactAssessment {impact_id: $impactId}),
               (p:ArticlePerson {person_id: $personId})
         MERGE (i)-[:IMPACTS_PERSON]->(p)`,
        { impactId, personId: resolved.id }
      );
      continue;
    }

    if (resolved.type === "company") {
      await query(
        `MATCH (i:ImpactAssessment {impact_id: $impactId}),
               (c:ArticleCompany {company_id: $companyId})
         MERGE (i)-[:IMPACTS_COMPANY]->(c)`,
        { impactId, companyId: resolved.id }
      );
    }
  }
}

async function createImpactAssessmentNode(impact) {
  const params = {
    impactId: impact.impact_id,
    impactDate: impact.impact_date,
    sourceEventId: impact.source_event_id,
    title: impact.title,
    category: impact.category,
    severity: impact.severity,
    baselLens: impact.basel_lens,
    rationale: impact.rationale,
    triggerText: impact.trigger_text || "",
    triggerEntity: impact.trigger_entity || "",
  };

  await query(
    `CREATE (i:ImpactAssessment {
       impact_id: $impactId,
       impact_date: $impactDate,
       source_event_id: $sourceEventId,
       title: $title,
       category: $category,
       severity: $severity,
       basel_lens: $baselLens,
       rationale: $rationale,
       trigger_text: $triggerText,
       trigger_entity: $triggerEntity
     })`,
    params
  );
}

/** Initialize LanceDB and open/create the news_events table. */
async function initLance() {
  if (newsTable) return newsTable;

  lanceConnection = await lancedb.connect(PATHS.lanceDb);

  const tables = await lanceConnection.tableNames();
  if (tables.includes("news_events")) {
    newsTable = await lanceConnection.openTable("news_events");
  }

  return newsTable;
}

/**
 * Ingest a news article through the full pipeline.
 *
 * @param {object} article
 * @param {string} article.title
 * @param {string} article.body
 * @param {string} article.source
 * @param {string} article.date
 * @param {string} article.url
 * @param {number} [article.sentiment_score] - Pre-computed sentiment (-1 to 1)
 * @returns {object} { event_id, matchedBorrowers, exposedBanks }
 */
export async function ingestNews(article) {
  await initGraph();
  await initLance();

  const eventId = `news-${uuidv4().slice(0, 8)}`;
  const fullText = `${article.title}\n\n${article.body}`;

  console.log(`[ingest] Processing: "${article.title}"`);

  // 1. Generate embedding
  const vector = await embed(fullText);

  // 2. Store in LanceDB
  const record = {
    event_id: eventId,
    title: article.title,
    source: article.source,
    date: article.date,
    url: article.url,
    text: fullText,
    vector,
  };

  if (newsTable) {
    await newsTable.add([record]);
  } else {
    newsTable = await lanceConnection.createTable("news_events", [record]);
  }

  // 3. Extract entities via unified LLM analysis (also computes sentiment + impacts)
  const matchedBorrowers = await extractEntities(fullText);
  const analysis = getLastAnalysis();
  const sentimentScore = article.sentiment_score ?? analysis?.sentiment?.score ?? RISK.defaultSentiment;
  console.log(
    `[ingest] Matched ${matchedBorrowers.length} borrower(s):`,
    matchedBorrowers.map((b) => b.borrower_name)
  );
  console.log(`[ingest] Sentiment score: ${sentimentScore} (${analysis?.sentiment?.rationale || "default"})`);

  // ── Log full LLM analysis ──
  llmLog(eventId, "LLM_ANALYSIS", {
    article: { title: article.title, source: article.source, date: article.date, url: article.url },
    sentiment: analysis?.sentiment,
    matchedBorrowers,
    persons: analysis?.persons,
    companies: analysis?.companies,
    actions: analysis?.actions,
    impacts: analysis?.impacts,
  });

  // 4. Create NewsEvent node in graph
  await query(
    `CREATE (n:NewsEvent {
       event_id: $id,
       title: $title,
       source: $source,
       date: $date,
       sentiment_score: $sentiment,
       url: $url
     })`,
    {
      id: eventId,
      title: article.title,
      source: article.source,
      date: article.date,
      sentiment: sentimentScore,
      url: article.url,
    }
  );

  // 4b. Persist explicit pointer to LanceDB memory record.
  const pointerId = `ptr-${eventId}`;
  await query(
    `MERGE (p:NewsMemoryPointer {pointer_id: $pointerId})
     SET p.event_id = $eventId,
         p.lance_table = $lanceTable,
         p.lance_key = $lanceKey,
         p.created_at = $createdAt`,
    {
      pointerId,
      eventId,
      lanceTable: "news_events",
      lanceKey: eventId,
      createdAt: new Date().toISOString(),
    }
  );
  await query(
    `MATCH (n:NewsEvent {event_id: $eventId}),
           (p:NewsMemoryPointer {pointer_id: $pointerId})
     MERGE (n)-[:HAS_MEMORY_POINTER]->(p)`,
    { eventId, pointerId }
  );

  // 5. Create MENTIONS_BORROWER edges for matched borrowers
  const exposedBanks = [];
  const impactedSectorIds = new Set();
  for (const borrower of matchedBorrowers) {
    await query(
      `MATCH (b:Borrower {borrower_id: $bId}),
             (n:NewsEvent {event_id: $nId})
       CREATE (n)-[:MENTIONS_BORROWER]->(b)`,
      { bId: borrower.borrower_id, nId: eventId }
    );
    impactedSectorIds.add(borrower.sector_id);

    // 6. Find all banks exposed to this borrower
    const banks = await findExposedBanks(borrower.borrower_name);
    for (const bank of banks) {
      exposedBanks.push({
        bank: bank.bank,
        borrower: borrower.borrower_name,
        sector_id: borrower.sector_id,
        exposure: bank.exposure,
        facility: bank.facility,
        reference: bank.reference,
      });
    }
  }

  for (const sectorId of impactedSectorIds) {
    await query(
      `MATCH (n:NewsEvent {event_id: $eventId}),
             (s:Sector {sector_id: $sectorId})
       MERGE (n)-[:IMPACTS_SECTOR]->(s)`,
      { eventId, sectorId }
    );
  }

  // 7. Persist named persons and companies extracted by the LLM so impacts can link to them.
  const persons = analysis?.persons || [];
  const companies = analysis?.companies || [];
  if (persons.length || companies.length) {
    await recordArticleEntities(eventId, persons, companies);
    console.log(`[ingest] Extracted ${persons.length} person(s), ${companies.length} company(ies) from article`);
  }

  const actions = Array.isArray(analysis?.actions) ? analysis.actions : [];
  const actionContexts = new Map();
  actions.forEach((action, index) => {
    const participants = dedupeParticipants(Array.isArray(action.participants) ? action.participants : []);
    if (participants.length === 0) {
      llmLog(eventId, "ACTION_SKIPPED_NO_PARTICIPANTS", { actionIndex: index, action });
      return;
    }

    const actionKey = (action.action_key || `action_${index + 1}`).trim();
    const actionId = `act-${eventId}-${slugifyValue(actionKey || String(index + 1))}`;
    const entityMeta = buildNodeEntityMeta(participants, article.title);
    actionContexts.set(actionKey, {
      actionId,
      action,
      participants,
      entityType: entityMeta.entityType,
      entityName: entityMeta.entityName,
    });
  });

  for (const actionContext of actionContexts.values()) {
    await createArticleAction({
      actionId: actionContext.actionId,
      actionDate: article.date,
      sourceEventId: eventId,
      entityType: actionContext.entityType,
      entityName: actionContext.entityName,
      summary: buildActionSummary(actionContext.action, article.title),
      dateReference: actionContext.action.date_reference || "",
      triggerText: actionContext.action.trigger_text || actionContext.action.date_reference || "",
    });
    await linkParticipantsToAction({
      actionId: actionContext.actionId,
      eventId,
      participants: actionContext.participants,
      matchedBorrowers,
      persons,
      companies,
    });
  }

  const impacts = assessArticleImpacts(article, matchedBorrowers, exposedBanks, analysis?.impacts);
  const fallbackActionContext = [...actionContexts.values()][0] || null;
  for (const impact of impacts) {
    const actionContext = actionContexts.get(impact.action_key) || fallbackActionContext;
    if (!actionContext) continue;

    const impactParticipants = dedupeParticipants(
      Array.isArray(impact.affected_targets) && impact.affected_targets.length > 0
        ? impact.affected_targets
        : actionContext.participants
    );
    const riskEntityMeta = buildNodeEntityMeta(
      impactParticipants.length > 0 ? impactParticipants : actionContext.participants,
      actionContext.entityName
    );

    impact.impact_date = article.date;
    impact.source_event_id = eventId;
    const signalId = `ars-${impact.impact_id}`;
    await createArticleRiskSignal({
      signalId,
      signalDate: article.date,
      sourceEventId: eventId,
      entityType: riskEntityMeta.entityType,
      entityName: riskEntityMeta.entityName,
      category: impact.category,
      severity: impact.severity,
      rationale: impact.rationale,
      triggerText: impact.trigger_text || "",
    });
    await createImpactAssessmentNode(impact);
    await query(
      `MATCH (a:ArticleAction {action_id: $actionId}),
             (s:ArticleRiskSignal {signal_id: $signalId})
       MERGE (a)-[:CREATES_RISK]->(s)`,
      { actionId: actionContext.actionId, signalId }
    );
    await query(
      `MATCH (s:ArticleRiskSignal {signal_id: $signalId}),
             (i:ImpactAssessment {impact_id: $impactId})
       MERGE (s)-[:RESULTS_IN_IMPACT]->(i)`,
      { signalId, impactId: impact.impact_id }
    );
    await linkParticipantsToRisk({
      signalId,
      eventId,
      participants: impactParticipants,
      matchedBorrowers,
      persons,
      companies,
    });
    await linkImpactToParticipants({
      impactId: impact.impact_id,
      eventId,
      participants: impactParticipants,
      matchedBorrowers,
      persons,
      companies,
    });
    await createArticleConsequence(impact, article.date, eventId);

    for (const bank of exposedBanks) {
      const institutionId = `inst-${bank.bank.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
      await query(
        `MATCH (i:ImpactAssessment {impact_id: $impactId}),
               (n:Institution {institution_id: $institutionId})
         MERGE (i)-[:IMPACTS_INSTITUTION]->(n)`,
        { impactId: impact.impact_id, institutionId }
      );
    }
  }

  console.log(
    `[ingest] Exposed banks:`,
    exposedBanks.map((e) => `${e.bank} → ${e.borrower}`)
  );

  return { eventId, pointerId, sentimentScore, matchedBorrowers, exposedBanks, impacts };
}

/** Search for similar news in LanceDB by vector similarity. */
export async function searchSimilarNews(text, limit = 5, options = {}) {
  await initLance();
  if (!newsTable) return [];

  const vector = await embed(text);
  const results = await newsTable.search(vector).limit(limit).toArray();

  return results
    .filter((r) => !options.excludeEventId || r.event_id !== options.excludeEventId)
    .map((r) => ({
      event_id: r.event_id,
      title: r.title,
      source: r.source,
      date: r.date,
      url: r.url,
      text: r.text,
      score: r._distance,
    }));
}
