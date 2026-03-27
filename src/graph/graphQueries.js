import {
  ensureTimeNodes,
  initGraph,
  linkArticleToEmbedding,
  linkArticleToEntity,
  linkEntityToEvent,
  linkEventToArticle,
  linkEventToMonth,
  linkRiskToEntity,
  linkRiskToEvent,
  linkRiskToMonth,
  normalizeMonthId,
  query,
  queryOne,
  upsertArticle,
  upsertEmbeddingPointer,
  upsertEntity,
  upsertEvent,
  upsertRiskSignal,
} from "./graphClient.js";
import { RISK, slugify } from "../utils/config.js";
import { namesReferToSameEntity } from "../utils/entityAliases.js";

const READ_ONLY_WRITE_GUARD = /\b(CREATE|MERGE|DELETE|DETACH|SET|DROP|ALTER|REMOVE|COPY|LOAD|INSTALL|EXPORT|IMPORT)\b/i;
const SEVERITY_SCORE = { low: 1, medium: 2, high: 3 };

function slugArticleEntityName(name = "") {
  return slugify(name).slice(0, 30);
}

function parseMetrics(metrics) {
  if (metrics == null || metrics === "") return {};
  if (typeof metrics === "object") return metrics;

  try {
    return JSON.parse(metrics);
  } catch {
    return {};
  }
}

function dedupeById(rows = [], key = "id") {
  return [...new Map(rows.filter((row) => row?.[key]).map((row) => [row[key], row])).values()];
}

function toArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeSeverity(value) {
  const severity = String(value || "medium").toLowerCase();
  return SEVERITY_SCORE[severity] ? severity : "medium";
}

function severityToScore(value) {
  return SEVERITY_SCORE[normalizeSeverity(value)] || SEVERITY_SCORE.medium;
}

function inMonthRange(monthId, from = "", to = "") {
  if (!monthId) return true;
  if (from && monthId < from) return false;
  if (to && monthId > to) return false;
  return true;
}

function average(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function makeNode(id, type, label, data = {}) {
  return { id, type, label, data };
}

function makeEdge(source, target, type, data = {}) {
  return {
    id: `${type}:${source}->${target}`,
    source,
    target,
    type,
    data,
  };
}

function inferRiskType(text = "") {
  const normalized = String(text).toLowerCase();
  if (/(capital|buffer|rwcr|cet1)/.test(normalized)) return "capital_pressure";
  if (/(credit|default|npl|asset quality|downgrade)/.test(normalized)) return "credit_risk";
  return "systemic_risk";
}

async function listArticles(limit = 50) {
  return query(
    `MATCH (a:Article)
     RETURN a.id AS id, a.title AS title, a.source AS source,
            a.published_at AS published_at, a.url AS url,
            a.sentiment AS sentiment, a.created_at AS created_at
     ORDER BY a.published_at DESC
     LIMIT ${Number(limit)}`
  );
}

async function listEntitiesInternal() {
  const rows = await query(
    `MATCH (e:Entity)
     OPTIONAL MATCH (e)-[:IN_SECTOR]->(s:Sector)
     RETURN e.id AS id, e.type AS type, e.name AS name, e.role AS role, e.sector AS sector, e.country AS country,
            s.id AS sector_id, s.name AS sector_name
     ORDER BY e.name ASC`
  );

  const entityMap = new Map();
  for (const row of rows) {
    const existing = entityMap.get(row.id) || {
      id: row.id,
      type: row.type,
      name: row.name,
      role: row.role,
      sector: row.sector || "",
      country: row.country || "",
      sectors: [],
    };

    if (row.sector_id && !existing.sectors.some((sector) => sector.id === row.sector_id)) {
      existing.sectors.push({ id: row.sector_id, name: row.sector_name });
    }

    entityMap.set(row.id, existing);
  }

  return [...entityMap.values()].sort((left, right) => left.name.localeCompare(right.name));
}

async function getArticleByRef(articleRef) {
  if (!articleRef) return null;
  return queryOne(
    `MATCH (a:Article {id: $articleId})
     RETURN a.id AS id, a.title AS title, a.source AS source, a.published_at AS published_at, a.url AS url, a.sentiment AS sentiment`,
    { articleId: articleRef }
  );
}

async function resolveEntity(entityRef) {
  if (!entityRef) return null;
  const entities = await listEntitiesInternal();
  const normalized = String(entityRef).trim().toLowerCase();
  return entities.find((entity) => entity.id === entityRef || entity.name.toLowerCase() === normalized || namesReferToSameEntity(entity.name, entityRef)) || null;
}

async function resolveSector(sectorRef) {
  const sectors = await listSectors();
  const normalized = String(sectorRef || "").trim().toLowerCase();
  return sectors.find((sector) => sector.id === sectorRef || sector.name.toLowerCase() === normalized) || null;
}

async function ensureLegacyArticle(articleId, title = "", source = "", publishedAt = "") {
  const resolvedArticleId = articleId || `article-legacy-${Date.now()}`;
  await upsertArticle({
    id: resolvedArticleId,
    title: title || resolvedArticleId,
    source,
    publishedAt,
    sentiment: 0,
  });
  return resolvedArticleId;
}

async function ensureLegacyEvent({ eventId, articleId, actorId, time, summary, type = "legacy_event" }) {
  const resolvedEventId = eventId || `evt-legacy-${slugify(summary || actorId || "event")}-${Date.now()}`;
  await upsertEvent({
    id: resolvedEventId,
    type,
    actor: actorId,
    metrics: {},
    time,
    summary,
    articleId,
  });
  await linkEventToArticle(resolvedEventId, articleId);

  if (actorId) {
    await linkEntityToEvent(actorId, resolvedEventId);
  }

  const timeNodes = await ensureTimeNodes(time);
  if (timeNodes?.monthId) {
    await linkEventToMonth(resolvedEventId, timeNodes.monthId);
  }

  return { eventId: resolvedEventId, monthId: timeNodes?.monthId || "" };
}

function collectNeighborhood(snapshot, seedIds, depth = 1) {
  const activeIds = new Set(seedIds.filter(Boolean));
  let frontier = new Set(activeIds);

  for (let level = 0; level < depth; level += 1) {
    const nextFrontier = new Set();

    for (const edge of snapshot.edges) {
      if (frontier.has(edge.source) || frontier.has(edge.target)) {
        activeIds.add(edge.source);
        activeIds.add(edge.target);
        nextFrontier.add(edge.source);
        nextFrontier.add(edge.target);
      }
    }

    frontier = nextFrontier;
  }

  return {
    nodes: snapshot.nodes.filter((node) => activeIds.has(node.id)),
    edges: snapshot.edges.filter((edge) => activeIds.has(edge.source) && activeIds.has(edge.target)),
    seedIds: [...seedIds.filter(Boolean)],
  };
}

export function buildArticlePersonId(eventId, name) {
  return `person-${eventId}-${slugArticleEntityName(name)}`;
}

export function buildArticleCompanyId(eventId, name) {
  return `company-${eventId}-${slugArticleEntityName(name)}`;
}

export async function listEntities(filters = {}) {
  return (await listEntitiesInternal())
    .filter((entity) => !filters.role || entity.role === filters.role)
    .filter((entity) => !filters.type || entity.type === filters.type)
    .filter((entity) => !filters.sector || entity.sector === filters.sector || entity.sectors.some((sector) => sector.name === filters.sector || sector.id === filters.sector));
}

export async function listEvents(limit = 100) {
  const rows = await query(
    `MATCH (evt:Event)
     OPTIONAL MATCH (evt)-[:FROM_ARTICLE]->(a:Article)
     OPTIONAL MATCH (evt)-[:EVENT_IN_MONTH]->(m:Month)
     RETURN evt.id AS id, evt.type AS type, evt.actor AS actor, evt.metrics AS metrics,
            evt.time AS time, evt.summary AS summary, evt.article_id AS article_id,
            a.id AS article_ref, a.title AS article_title, a.source AS article_source,
            m.id AS month_id
     ORDER BY evt.time DESC
     LIMIT ${Number(limit)}`
  );

  return rows.map((row) => ({
    ...row,
    metrics: parseMetrics(row.metrics),
    month_id: row.month_id || normalizeMonthId(row.time) || "",
  }));
}

export async function listRiskSignals(limit = 100) {
  const rows = await query(
    `MATCH (r:RiskSignal)
     OPTIONAL MATCH (r)-[:BELONGS_TO]->(e:Entity)
     OPTIONAL MATCH (evt:Event)-[:DERIVED_RISK]->(r)
     OPTIONAL MATCH (evt)-[:FROM_ARTICLE]->(a:Article)
     OPTIONAL MATCH (r)-[:SIGNAL_IN_MONTH]->(m:Month)
     RETURN r.id AS id, r.type AS type, r.severity AS severity, r.direction AS direction,
            r.entity_id AS entity_id, r.event_id AS event_id, r.time AS time,
            r.rationale AS rationale, r.created_at AS created_at,
            e.name AS entity_name, e.role AS entity_role,
            evt.summary AS event_summary, evt.type AS event_type,
            a.id AS article_id, a.title AS article_title,
            m.id AS month_id
     ORDER BY r.time DESC, r.created_at DESC
     LIMIT ${Number(limit)}`
  );

  return rows.map((row) => ({
    ...row,
    severity: normalizeSeverity(row.severity),
    month_id: row.month_id || normalizeMonthId(row.time) || "",
  }));
}

export async function listInstitutions() {
  const entities = await listEntities({ role: "bank" });
  return entities.map((entity) => ({
    id: entity.id,
    name: entity.name,
    country: entity.country || "",
    dsib_status: "",
  }));
}

export async function listBorrowers() {
  const entities = await listEntities();
  return entities
    .filter((entity) => entity.role !== "bank" && entity.type !== "person")
    .map((entity) => ({
      id: entity.id,
      name: entity.name,
      country: entity.country || "",
      sector_id: entity.sectors[0]?.id || (entity.sector ? `sector-${slugify(entity.sector)}` : ""),
    }));
}

export async function listSectors() {
  return query(
    `MATCH (s:Sector)
     RETURN s.id AS id, s.name AS name
     ORDER BY s.name ASC`
  );
}

export async function listNewsEvents(limit = 50) {
  const articles = await listArticles(limit);
  return articles.map((article) => ({
    id: article.id,
    title: article.title,
    source: article.source,
    date: article.published_at,
    sentiment_score: article.sentiment,
    url: article.url,
  }));
}

export async function listImpactAssessments(limit = 100) {
  const signals = await listRiskSignals(limit);
  return signals.map((signal) => ({
    id: signal.id,
    impact_date: signal.time,
    source_event_id: signal.event_id,
    title: signal.event_summary || signal.type,
    category: signal.type,
    severity: signal.severity,
    basel_lens: signal.type,
    rationale: signal.rationale,
    trigger_text: signal.event_summary || "",
    trigger_entity: signal.entity_name || signal.entity_id,
  }));
}

export async function listSupervisoryAlerts(limit = 100) {
  const alerts = await query(
    `MATCH (r:RiskSignal)-[:BELONGS_TO]->(bank:Entity)
     WHERE bank.role = 'bank'
     OPTIONAL MATCH (evt:Event)-[:DERIVED_RISK]->(r)
     OPTIONAL MATCH (evt)-[:FROM_ARTICLE]->(a:Article)
     OPTIONAL MATCH (borrower:Entity)-[:INVOLVED_IN]->(evt)
     RETURN r.id AS id, r.time AS alert_date, bank.name AS bank_name,
            borrower.name AS borrower_name, r.type AS type,
            r.severity AS severity, r.rationale AS rationale,
            a.title AS news_title, a.source AS news_source,
            evt.summary AS event_summary
     ORDER BY r.time DESC
     LIMIT ${Number(limit * 3)}`
  );

  return dedupeById(
    alerts
      .filter((row) => row.bank_name)
      .map((row) => ({
        id: row.id,
        alert_date: row.alert_date,
        bank: row.bank_name,
        borrower: row.borrower_name || "",
        risk_score: severityToScore(row.severity) / 3,
        news_title: row.news_title || row.event_summary || row.type,
        news_source: row.news_source || "graph",
        status: row.severity === "high" ? "open" : "watch",
        consequence: row.type,
        impact_summary: row.rationale || row.event_summary || "",
        pillar3_reference: "",
      }))
      .slice(0, limit)
  );
}

export async function getGraphSnapshot() {
  const [articles, entities, events, signals, sectors, years, months, embeddings, involvedEdges, derivedEdges, articleEdges, belongsEdges, yearEdges, eventMonthEdges, signalMonthEdges, mentionEdges, embeddingEdges] = await Promise.all([
    listArticles(1000),
    listEntitiesInternal(),
    listEvents(2000),
    listRiskSignals(2000),
    listSectors(),
    query(`MATCH (y:Year) RETURN y.id AS id ORDER BY y.id ASC`),
    query(`MATCH (m:Month) RETURN m.id AS id, m.year_id AS year_id ORDER BY m.id ASC`),
    query(`MATCH (p:EmbeddingPointer) RETURN p.id AS id, p.article_id AS article_id, p.lance_table AS lance_table, p.lance_key AS lance_key, p.created_at AS created_at`),
    query(`MATCH (e:Entity)-[:INVOLVED_IN]->(evt:Event) RETURN e.id AS source, evt.id AS target`),
    query(`MATCH (evt:Event)-[:DERIVED_RISK]->(r:RiskSignal) RETURN evt.id AS source, r.id AS target`),
    query(`MATCH (evt:Event)-[:FROM_ARTICLE]->(a:Article) RETURN evt.id AS source, a.id AS target`),
    query(`MATCH (r:RiskSignal)-[:BELONGS_TO]->(e:Entity) RETURN r.id AS source, e.id AS target`),
    query(`MATCH (y:Year)-[:HAS_MONTH]->(m:Month) RETURN y.id AS source, m.id AS target`),
    query(`MATCH (evt:Event)-[:EVENT_IN_MONTH]->(m:Month) RETURN evt.id AS source, m.id AS target`),
    query(`MATCH (r:RiskSignal)-[:SIGNAL_IN_MONTH]->(m:Month) RETURN r.id AS source, m.id AS target`),
    query(`MATCH (a:Article)-[:MENTIONS]->(e:Entity) RETURN a.id AS source, e.id AS target`),
    query(`MATCH (a:Article)-[:HAS_EMBEDDING]->(p:EmbeddingPointer) RETURN a.id AS source, p.id AS target`),
  ]);

  const nodes = [
    ...articles.map((row) => makeNode(row.id, "Article", row.title || row.id, row)),
    ...entities.map((row) => makeNode(row.id, "Entity", row.name || row.id, row)),
    ...events.map((row) => makeNode(row.id, "Event", row.summary || row.type || row.id, row)),
    ...signals.map((row) => makeNode(row.id, "RiskSignal", `${row.type}:${row.severity}`, row)),
    ...sectors.map((row) => makeNode(row.id, "Sector", row.name || row.id, row)),
    ...years.map((row) => makeNode(row.id, "Year", row.id, row)),
    ...months.map((row) => makeNode(row.id, "Month", row.id, row)),
    ...embeddings.map((row) => makeNode(row.id, "EmbeddingPointer", row.lance_key || row.id, row)),
  ];

  const edges = [
    ...involvedEdges.map((row) => makeEdge(row.source, row.target, "INVOLVED_IN")),
    ...derivedEdges.map((row) => makeEdge(row.source, row.target, "DERIVED_RISK")),
    ...articleEdges.map((row) => makeEdge(row.source, row.target, "FROM_ARTICLE")),
    ...belongsEdges.map((row) => makeEdge(row.source, row.target, "BELONGS_TO")),
    ...yearEdges.map((row) => makeEdge(row.source, row.target, "HAS_MONTH")),
    ...eventMonthEdges.map((row) => makeEdge(row.source, row.target, "EVENT_IN_MONTH")),
    ...signalMonthEdges.map((row) => makeEdge(row.source, row.target, "SIGNAL_IN_MONTH")),
    ...mentionEdges.map((row) => makeEdge(row.source, row.target, "MENTIONS")),
    ...embeddingEdges.map((row) => makeEdge(row.source, row.target, "HAS_EMBEDDING")),
  ];

  return { nodes, edges };
}

export async function getEntityDetail(entityRef) {
  const entity = await resolveEntity(entityRef);
  if (!entity) return null;

  const [events, risks] = await Promise.all([
    getEventsForEntity(entity.id),
    getRiskSignals({ entity: entity.id }),
  ]);

  return { entity, events, risks };
}

export async function getEventsForEntity(entityRef, filters = {}) {
  const entity = await resolveEntity(entityRef);
  if (!entity) return [];

  const rows = await query(
    `MATCH (e:Entity {id: $entityId})-[:INVOLVED_IN]->(evt:Event)
     OPTIONAL MATCH (evt)-[:FROM_ARTICLE]->(a:Article)
     OPTIONAL MATCH (evt)-[:EVENT_IN_MONTH]->(m:Month)
     RETURN evt.id AS id, evt.type AS type, evt.actor AS actor, evt.metrics AS metrics,
            evt.time AS time, evt.summary AS summary, evt.article_id AS article_id,
            a.title AS article_title, a.source AS article_source, a.url AS article_url,
            m.id AS month_id
     ORDER BY evt.time DESC`,
    { entityId: entity.id }
  );

  return rows
    .map((row) => ({
      ...row,
      metrics: parseMetrics(row.metrics),
      month_id: row.month_id || normalizeMonthId(row.time) || "",
    }))
    .filter((row) => !filters.type || row.type === filters.type)
    .filter((row) => inMonthRange(row.month_id || normalizeMonthId(row.time) || "", filters.from || "", filters.to || ""));
}

export async function getRiskSignals(filters = {}) {
  const rows = await listRiskSignals(2000);
  let entityId = "";

  if (filters.entity) {
    const entity = await resolveEntity(filters.entity);
    entityId = entity?.id || "";
  }

  return rows.filter((row) => {
    if (entityId && row.entity_id !== entityId) return false;
    if (filters.type && row.type !== filters.type) return false;
    if (filters.severity && normalizeSeverity(row.severity) !== normalizeSeverity(filters.severity)) return false;
    if (!inMonthRange(row.month_id || normalizeMonthId(row.time) || "", filters.from || "", filters.to || "")) return false;
    return true;
  });
}

export async function getRiskTrends(entityRef, type, from = "", to = "") {
  const signals = await getRiskSignals({ entity: entityRef, type, from, to });
  const buckets = new Map();

  for (const signal of signals) {
    const month = signal.month_id || normalizeMonthId(signal.time);
    if (!month) continue;
    const bucket = buckets.get(month) || { month, count: 0, severities: [] };
    bucket.count += 1;
    bucket.severities.push(severityToScore(signal.severity));
    buckets.set(month, bucket);
  }

  return [...buckets.values()]
    .sort((left, right) => left.month.localeCompare(right.month))
    .map((bucket) => ({
      month: bucket.month,
      count: bucket.count,
      avg_severity: average(bucket.severities),
    }));
}

export async function getMetricTrends(entityRef, metric, from = "", to = "") {
  const events = await getEventsForEntity(entityRef, { from, to });
  const buckets = new Map();

  for (const event of events) {
    const metricValue = Number(event.metrics?.[metric]);
    const month = event.month_id || normalizeMonthId(event.time);
    if (!Number.isFinite(metricValue) || !month) continue;

    const bucket = buckets.get(month) || { month, values: [] };
    bucket.values.push(metricValue);
    buckets.set(month, bucket);
  }

  return [...buckets.values()]
    .sort((left, right) => left.month.localeCompare(right.month))
    .map((bucket) => ({
      month: bucket.month,
      value: average(bucket.values),
    }));
}

export async function getGraphExploration({ entry, id, depth = 2 }) {
  const snapshot = await getGraphSnapshot();
  let seedIds = [];

  if (entry === "entity") {
    const entity = await resolveEntity(id);
    seedIds = entity ? [entity.id] : [];
  } else if (entry === "risk" || entry === "article" || entry === "time") {
    seedIds = [id];
  } else if (entry === "sector") {
    const sector = await resolveSector(id);
    seedIds = sector ? [sector.id] : [];
  }

  return collectNeighborhood(snapshot, seedIds, depth);
}

export async function getCausationPath(riskSignalId) {
  return queryOne(
    `MATCH (evt:Event)-[:DERIVED_RISK]->(r:RiskSignal {id: $riskSignalId})-[:BELONGS_TO]->(e:Entity)
     OPTIONAL MATCH (evt)-[:FROM_ARTICLE]->(a:Article)
     OPTIONAL MATCH (r)-[:SIGNAL_IN_MONTH]->(m:Month)
     RETURN r.id AS risk_id, r.type AS risk_type, r.severity AS severity, r.direction AS direction,
            e.id AS entity_id, e.name AS entity_name, e.role AS entity_role,
            evt.id AS event_id, evt.type AS event_type, evt.summary AS event_summary,
            a.id AS article_id, a.title AS article_title, a.source AS article_source, a.url AS article_url, a.published_at AS article_published_at,
            m.id AS month_id,
            r.rationale AS rationale`,
    { riskSignalId }
  );
}

export async function findExposedBanks(borrowerName) {
  const borrower = await resolveEntity(borrowerName);
  if (!borrower) return [];

  return query(
    `MATCH (target:Entity {id: $entityId})-[:INVOLVED_IN]->(evt:Event)<-[:INVOLVED_IN]-(bank:Entity)
     WHERE bank.role = 'bank' AND bank.id <> $entityId
     RETURN bank.name AS bank, count(DISTINCT evt) * 1000000 AS exposure,
            'co_involvement' AS facility, '' AS reference
     ORDER BY exposure DESC`,
    { entityId: borrower.id }
  );
}

export async function findSectorConcentration(sectorName) {
  const sector = await resolveSector(sectorName);
  if (!sector) return [];

  return query(
    `MATCH (e:Entity)-[:IN_SECTOR]->(s:Sector {id: $sectorId})
     OPTIONAL MATCH (e)-[:INVOLVED_IN]->(evt:Event)
     RETURN '' AS bank, e.name AS borrower, count(DISTINCT evt) AS exposure
     ORDER BY exposure DESC`,
    { sectorId: sector.id }
  );
}

export async function findCrossBankOverlap() {
  return query(
    `MATCH (left:Entity)-[:INVOLVED_IN]->(evt:Event)<-[:INVOLVED_IN]-(right:Entity)
     WHERE left.role = 'bank' AND right.role = 'bank' AND left.id < right.id
     RETURN left.name AS bank_a, right.name AS bank_b, count(DISTINCT evt) AS overlap_count
     ORDER BY overlap_count DESC`
  );
}

export async function findBorrowerOverlap(borrowerName) {
  return findExposedBanks(borrowerName);
}

export async function getBankSectors(bankName) {
  const bank = await resolveEntity(bankName);
  if (!bank) return [];

  return query(
    `MATCH (e:Entity {id: $entityId})-[:IN_SECTOR]->(s:Sector)
     RETURN s.name AS sector, s.id AS id, 0 AS exposure, 1 AS risk_weight`,
    { entityId: bank.id }
  );
}

export async function getBankBorrowers(bankName) {
  const bank = await resolveEntity(bankName);
  if (!bank) return [];

  return query(
    `MATCH (bank:Entity {id: $bankId})-[:INVOLVED_IN]->(evt:Event)<-[:INVOLVED_IN]-(other:Entity)
     WHERE other.id <> $bankId
     RETURN other.name AS borrower, other.id AS id,
            count(DISTINCT evt) * 1000000 AS exposure,
            COALESCE(other.sector, '') AS sector
     ORDER BY exposure DESC`,
    { bankId: bank.id }
  );
}

export async function getBankBorrowersWithSignals(bankName) {
  const bank = await resolveEntity(bankName);
  if (!bank) return [];

  return query(
    `MATCH (bank:Entity {id: $bankId})-[:INVOLVED_IN]->(evt:Event)<-[:INVOLVED_IN]-(other:Entity)
     OPTIONAL MATCH (sig:RiskSignal)-[:BELONGS_TO]->(other)
     WHERE other.id <> $bankId
     RETURN other.name AS borrower, other.id AS id,
            count(DISTINCT evt) * 1000000 AS exposure,
            COALESCE(other.sector, '') AS sector,
            count(DISTINCT sig) AS signal_count
     ORDER BY exposure DESC`,
    { bankId: bank.id }
  );
}

export async function getBankSupervisoryAlerts(bankName) {
  const bank = await resolveEntity(bankName);
  if (!bank) return [];

  const rows = await query(
    `MATCH (r:RiskSignal)-[:BELONGS_TO]->(bank:Entity {id: $bankId})
     OPTIONAL MATCH (evt:Event)-[:DERIVED_RISK]->(r)
     OPTIONAL MATCH (evt)-[:FROM_ARTICLE]->(a:Article)
     OPTIONAL MATCH (borrower:Entity)-[:INVOLVED_IN]->(evt)
     RETURN r.id AS id, r.time AS date, bank.name AS bank, borrower.name AS borrower,
            ${Number(RISK.alertThreshold)} AS risk_score,
            a.source AS news_source, a.title AS news_title,
            '' AS pillar3_reference,
            CASE WHEN r.severity = 'high' THEN 'open' ELSE 'watch' END AS status,
            r.type AS consequence, r.rationale AS impact_summary
     ORDER BY r.time DESC`,
    { bankId: bank.id }
  );

  return dedupeById(rows).filter((row) => row.bank);
}

export async function getBorrowerNews(borrowerName) {
  const borrower = await resolveEntity(borrowerName);
  if (!borrower) return [];

  return query(
    `MATCH (a:Article)-[:MENTIONS]->(e:Entity {id: $entityId})
     RETURN a.id AS event_id, a.title AS title, a.source AS source,
            a.published_at AS date, a.sentiment AS sentiment_score, a.url AS url
     ORDER BY a.published_at DESC`,
    { entityId: borrower.id }
  );
}

export async function getNewsMemoryPointers(eventId) {
  const direct = await query(
    `MATCH (a:Article {id: $id})-[:HAS_EMBEDDING]->(p:EmbeddingPointer)
     RETURN p.id AS pointer_id, p.lance_table AS lance_table, p.lance_key AS lance_key`,
    { id: eventId }
  );
  if (direct.length > 0) return direct;

  return query(
    `MATCH (evt:Event {id: $id})-[:FROM_ARTICLE]->(a:Article)-[:HAS_EMBEDDING]->(p:EmbeddingPointer)
     RETURN p.id AS pointer_id, p.lance_table AS lance_table, p.lance_key AS lance_key`,
    { id: eventId }
  );
}

export async function listNewsMemoryPointers(limit = 200) {
  return query(
    `MATCH (a:Article)-[:HAS_EMBEDDING]->(p:EmbeddingPointer)
     RETURN a.id AS event_id, a.title AS title, a.published_at AS date,
            p.id AS pointer_id, p.lance_table AS lance_table, p.lance_key AS lance_key
     ORDER BY a.published_at DESC
     LIMIT ${Number(limit)}`
  );
}

export async function listBorrowerSignalTimeline(limit = 500) {
  return query(
    `MATCH (r:RiskSignal)-[:BELONGS_TO]->(borrower:Entity)
     OPTIONAL MATCH (evt:Event)-[:DERIVED_RISK]->(r)
     OPTIONAL MATCH (bank:Entity)-[:INVOLVED_IN]->(evt)
     WHERE borrower.role <> 'bank'
     RETURN COALESCE(bank.name, '') AS bank, borrower.name AS borrower, borrower.id AS borrower_id,
            r.id AS signal_id, r.time AS signal_date,
            evt.summary AS action, r.type AS consequence,
            r.rationale AS impact_summary,
            evt.id AS event_id
     ORDER BY r.time DESC
     LIMIT ${Number(limit)}`
  );
}

export async function getBorrowerNeighborhood(borrowerName) {
  const [banks, news, overlaps] = await Promise.all([
    findExposedBanks(borrowerName),
    getBorrowerNews(borrowerName),
    findBorrowerOverlap(borrowerName),
  ]);

  return { banks, news, overlaps };
}

export async function getNodeNeighborhood(nodeId) {
  const snapshot = await getGraphSnapshot();
  return collectNeighborhood(snapshot, [nodeId], 1);
}

export async function runReadOnlyGraphQuery(cypher) {
  const queryText = String(cypher || "").trim();
  if (!queryText) return [];
  if (READ_ONLY_WRITE_GUARD.test(queryText)) {
    throw new Error("Only read-only graph queries are allowed.");
  }
  return query(queryText);
}

export async function getExposureDetails(bankName, borrowerName) {
  const bank = await resolveEntity(bankName);
  const borrower = await resolveEntity(borrowerName);
  if (!bank || !borrower) return null;

  const row = await queryOne(
    `MATCH (bank:Entity {id: $bankId})-[:INVOLVED_IN]->(evt:Event)<-[:INVOLVED_IN]-(borrower:Entity {id: $borrowerId})
     RETURN count(DISTINCT evt) * 1000000 AS exposure,
            'co_involvement' AS facility,
            '' AS reference`,
    { bankId: bank.id, borrowerId: borrower.id }
  );

  return row?.exposure ? row : null;
}

export async function getSectorRiskWeight(bankName, sectorName) {
  const bank = await resolveEntity(bankName);
  const sector = await resolveSector(sectorName);
  if (!bank || !sector) return { risk_weight: RISK.defaultSectorWeight, exposure: 0 };

  const row = await queryOne(
    `MATCH (bank:Entity {id: $bankId})-[:INVOLVED_IN]->(evt:Event)<-[:INVOLVED_IN]-(other:Entity)-[:IN_SECTOR]->(s:Sector {id: $sectorId})
     OPTIONAL MATCH (sig:RiskSignal)-[:BELONGS_TO]->(other)
     RETURN ${Number(RISK.defaultSectorWeight)} + (count(DISTINCT sig) * 0.05) AS risk_weight,
            count(DISTINCT evt) AS exposure`,
    { bankId: bank.id, sectorId: sector.id }
  );

  return row || { risk_weight: RISK.defaultSectorWeight, exposure: 0 };
}

export async function getCausationChain(entityId, filters = {}) {
  const entity = await resolveEntity(entityId);
  if (!entity) return { entity: null, events: [], risks: [], articles: [], chain: [] };

  const [events, risks] = await Promise.all([
    getEventsForEntity(entity.id, { from: filters.from, to: filters.to }),
    getRiskSignals({ entity: entity.id, type: filters.type, from: filters.from, to: filters.to }),
  ]);

  const articleIds = [...new Set(events.map((event) => event.article_id).filter(Boolean))];
  const articles = dedupeById(
    await Promise.all(articleIds.map((articleId) => getArticleByRef(articleId)))
  ).filter(Boolean);

  const articleMap = new Map(articles.map((article) => [article.id, article]));
  const chain = [];

  for (const event of events) {
    chain.push({
      from: entity.name,
      to: event.summary || event.type || event.id,
      relationship: "INVOLVED_IN",
    });

    if (event.article_id && articleMap.has(event.article_id)) {
      chain.push({
        from: event.summary || event.type || event.id,
        to: articleMap.get(event.article_id).title || event.article_id,
        relationship: "FROM_ARTICLE",
      });
    }
  }

  for (const risk of risks) {
    chain.push({
      from: entity.name,
      to: `${risk.type} (${risk.severity})`,
      relationship: "BELONGS_TO",
    });
  }

  return {
    entity: {
      id: entity.id,
      label: entity.name,
      type: entity.type,
      role: entity.role,
      sector: entity.sector,
      sectors: entity.sectors,
    },
    events,
    risks,
    articles,
    chain,
  };
}

export async function getRiskHeatmap(from = "", to = "") {
  const signals = (await listRiskSignals(2000))
    .filter((signal) => signal.entity_role === "bank")
    .filter((signal) => inMonthRange(signal.month_id || normalizeMonthId(signal.time) || "", from, to));
  const banks = [...new Set(signals.map((signal) => signal.entity_name).filter(Boolean))].sort();
  const riskTypes = [...new Set(signals.map((signal) => signal.type).filter(Boolean))].sort();
  const matrix = new Map();

  for (const signal of signals) {
    const bank = signal.entity_name;
    const riskType = signal.type;
    const key = `${bank}::${riskType}`;
    const bucket = matrix.get(key) || {
      bank,
      riskType,
      signal_count: 0,
      high_count: 0,
      severity_score: 0,
      exposure: 0,
      borrower_count: 0,
    };

    bucket.signal_count += 1;
    bucket.high_count += signal.severity === "high" ? 1 : 0;
    bucket.severity_score += severityToScore(signal.severity);
    matrix.set(key, bucket);
  }

  return {
    banks,
    riskTypes,
    columnLabel: "Risk Type",
    cells: [...matrix.values()].map((cell) => ({
      bank: cell.bank,
      risk_type: cell.riskType,
      exposure: cell.exposure,
      risk_weight: cell.signal_count ? cell.severity_score / cell.signal_count : RISK.defaultSectorWeight,
      borrower_count: cell.borrower_count,
      signal_count: cell.signal_count,
      high_count: cell.high_count,
      avg_severity: cell.signal_count ? cell.severity_score / cell.signal_count : 0,
    })),
  };
}

export async function getEntityRelated(entityId) {
  const graph = await getGraphExploration({ entry: "entity", id: entityId, depth: 1 });
  return {
    node: graph.nodes.find((node) => node.id === entityId) || null,
    related: graph.nodes.filter((node) => node.id !== entityId),
    edges: graph.edges,
  };
}

export async function recordArticleEntities(eventId, persons = [], companies = []) {
  const articleId = await ensureLegacyArticle(eventId, eventId, "graph", new Date().toISOString().slice(0, 10));
  const created = [];

  for (const person of toArray(persons)) {
    if (!person?.name) continue;
    const personId = buildArticlePersonId(eventId, person.name);
    await upsertEntity({
      id: personId,
      name: person.name,
      type: "person",
      role: person.role || "person",
    });
    await linkArticleToEntity(articleId, personId);
    created.push(personId);
  }

  for (const company of toArray(companies)) {
    if (!company?.name) continue;
    const companyId = buildArticleCompanyId(eventId, company.name);
    await upsertEntity({
      id: companyId,
      name: company.name,
      type: "organization",
      role: company.role || "company",
    });
    await linkArticleToEntity(articleId, companyId);
    created.push(companyId);
  }

  return { articleId, created };
}

export async function getNewsEventDetail(eventId) {
  const article = (await getArticleByRef(eventId)) || (await queryOne(
    `MATCH (evt:Event {id: $eventId})-[:FROM_ARTICLE]->(a:Article)
     RETURN a.id AS id, a.title AS title, a.source AS source, a.published_at AS published_at, a.url AS url, a.sentiment AS sentiment`,
    { eventId }
  ));

  if (!article) return null;

  const [entities, events, signals, pointers] = await Promise.all([
    query(
      `MATCH (a:Article {id: $articleId})-[:MENTIONS]->(e:Entity)
       RETURN e.id AS id, e.name AS name, e.type AS type, e.role AS role
       ORDER BY e.name ASC`,
      { articleId: article.id }
    ),
    query(
      `MATCH (evt:Event)-[:FROM_ARTICLE]->(a:Article {id: $articleId})
       RETURN evt.id AS id, evt.type AS type, evt.summary AS summary, evt.time AS time, evt.metrics AS metrics`,
      { articleId: article.id }
    ),
    query(
      `MATCH (evt:Event)-[:FROM_ARTICLE]->(a:Article {id: $articleId})
       MATCH (evt)-[:DERIVED_RISK]->(r:RiskSignal)
       RETURN r.id AS id, r.type AS type, r.severity AS severity, r.direction AS direction, r.rationale AS rationale`,
      { articleId: article.id }
    ),
    getNewsMemoryPointers(article.id),
  ]);

  return {
    article,
    entities,
    events: events.map((event) => ({ ...event, metrics: parseMetrics(event.metrics) })),
    signals: dedupeById(signals),
    pointers,
  };
}

export async function deleteAllNewsData() {
  await query(`MATCH (p:EmbeddingPointer) DETACH DELETE p`);
  await query(`MATCH (r:RiskSignal) DETACH DELETE r`);
  await query(`MATCH (evt:Event) DETACH DELETE evt`);
  await query(`MATCH (a:Article) DETACH DELETE a`);
  await query(`MATCH (m:Month) DETACH DELETE m`);
  await query(`MATCH (y:Year) DETACH DELETE y`);
}

export async function recordBorrowerSignal({ signalId, signalDate, action, consequence, impactSummary, borrowerName, eventId }) {
  const borrowerId = await upsertEntity({
    id: `org-${slugify(borrowerName)}`,
    name: borrowerName,
    type: "organization",
    role: "company",
  });

  const articleId = await ensureLegacyArticle(eventId || signalId, impactSummary || borrowerName, "graph", signalDate || "");
  const { eventId: resolvedEventId, monthId } = await ensureLegacyEvent({
    eventId,
    articleId,
    actorId: borrowerId,
    time: signalDate ? normalizeMonthId(signalDate) || signalDate : "",
    summary: impactSummary || consequence || action || borrowerName,
    type: "legacy_borrower_signal",
  });

  await upsertRiskSignal({
    id: signalId,
    type: inferRiskType(`${action} ${consequence} ${impactSummary}`),
    severity: "medium",
    direction: "negative",
    entityId: borrowerId,
    eventId: resolvedEventId,
    time: signalDate ? normalizeMonthId(signalDate) || signalDate : "",
    rationale: impactSummary || consequence || action || "",
  });
  await linkRiskToEntity(signalId, borrowerId);
  await linkRiskToEvent(resolvedEventId, signalId);
  if (monthId) {
    await linkRiskToMonth(signalId, monthId);
  }
}

export async function recordSupervisoryAlert({ alertId, alertDate, bankName, borrowerName, action, consequence, impactSummary, riskScore, newsTitle, newsSource, pillar3Reference, eventId }) {
  const bankId = await upsertEntity({
    id: `org-${slugify(bankName)}`,
    name: bankName,
    type: "organization",
    role: "bank",
  });

  const borrowerId = await upsertEntity({
    id: `org-${slugify(borrowerName)}`,
    name: borrowerName,
    type: "organization",
    role: "company",
  });

  const articleId = await ensureLegacyArticle(eventId || alertId, newsTitle || impactSummary || alertId, newsSource || "graph", alertDate || "");
  const { eventId: resolvedEventId, monthId } = await ensureLegacyEvent({
    eventId,
    articleId,
    actorId: bankId,
    time: alertDate ? normalizeMonthId(alertDate) || alertDate : "",
    summary: impactSummary || consequence || action || newsTitle || borrowerName,
    type: "legacy_supervisory_alert",
  });

  await linkEntityToEvent(borrowerId, resolvedEventId);

  await upsertRiskSignal({
    id: alertId,
    type: inferRiskType(`${consequence} ${impactSummary}`),
    severity: riskScore >= 0.66 ? "high" : riskScore >= 0.33 ? "medium" : "low",
    direction: "negative",
    entityId: bankId,
    eventId: resolvedEventId,
    time: alertDate ? normalizeMonthId(alertDate) || alertDate : "",
    rationale: [impactSummary, `borrower=${borrowerName}`, pillar3Reference ? `reference=${pillar3Reference}` : ""].filter(Boolean).join(" | "),
  });
  await linkRiskToEntity(alertId, bankId);
  await linkRiskToEvent(resolvedEventId, alertId);
  if (monthId) {
    await linkRiskToMonth(alertId, monthId);
  }
}

export async function getSystemRiskTrends(from = "", to = "") {
  const signals = await listRiskSignals(2000);
  const buckets = new Map();

  for (const signal of signals) {
    const month = signal.month_id || normalizeMonthId(signal.time);
    if (!month || !inMonthRange(month, from, to)) continue;
    const bucket = buckets.get(month) || { month, high: 0, medium: 0, low: 0, total: 0 };
    bucket[normalizeSeverity(signal.severity)] += 1;
    bucket.total += 1;
    buckets.set(month, bucket);
  }

  return [...buckets.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export async function getEmergingRisks(limit = 5) {
  const signals = await listRiskSignals(2000);
  const byType = new Map();

  for (const signal of signals) {
    const month = signal.month_id || normalizeMonthId(signal.time);
    if (!month) continue;
    const bucket = byType.get(signal.type) || { type: signal.type, total: 0, highCount: 0, months: new Map() };
    bucket.total += 1;
    if (signal.severity === "high") bucket.highCount += 1;
    bucket.months.set(month, (bucket.months.get(month) || 0) + 1);
    byType.set(signal.type, bucket);
  }

  return [...byType.values()]
    .map((bucket) => {
      const sortedMonths = [...bucket.months.entries()].sort((a, b) => a[0].localeCompare(b[0]));
      const recentMonths = sortedMonths.slice(-6).map(([month, count]) => ({ month, count }));
      const last = recentMonths.at(-1)?.count || 0;
      const prev = recentMonths.at(-2)?.count || 0;
      const trend = last > prev ? "rising" : last < prev ? "falling" : "flat";
      const acceleration = last - prev;

      return { type: bucket.type, total: bucket.total, highCount: bucket.highCount, trend, acceleration, recentMonths };
    })
    .sort((a, b) => b.acceleration - a.acceleration || b.total - a.total)
    .slice(0, limit);
}

export async function getEntityRiskTrends(entityRef, from = "", to = "") {
  const signals = await getRiskSignals({ entity: entityRef, from, to });
  const monthSet = new Set();
  const typeSet = new Set();
  const buckets = new Map();

  for (const signal of signals) {
    const month = signal.month_id || normalizeMonthId(signal.time);
    if (!month) continue;
    monthSet.add(month);
    typeSet.add(signal.type);
    const key = `${month}::${signal.type}`;
    buckets.set(key, (buckets.get(key) || 0) + 1);
  }

  const months = [...monthSet].sort();
  const series = {};
  for (const type of typeSet) {
    series[type] = months.map((m) => buckets.get(`${m}::${type}`) || 0);
  }

  return { months, series };
}

export async function recordEmbeddingPointer({ articleId, pointerId, lanceTable = "news", lanceKey }) {
  await upsertEmbeddingPointer({ id: pointerId, articleId, lanceTable, lanceKey });
  await linkArticleToEmbedding(articleId, pointerId);
}