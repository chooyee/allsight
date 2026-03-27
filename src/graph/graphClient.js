import kuzu from "kuzu";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { PATHS, slugify } from "../utils/config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, "kuzu_schema.cypher");

let db = null;
let conn = null;

function attachQueryContext(err, cypher, params) {
  const error = err instanceof Error ? err : new Error(String(err));
  error.queryContext = {
    cypher,
    params: params ?? null,
  };

  if (!error.message.includes("params:")) {
    const serializedParams = params === undefined ? "null" : JSON.stringify(params);
    error.message = `${error.message} | params: ${serializedParams}`;
  }

  return error;
}

function splitSchemaStatements(schema) {
  return schema
    .split(";")
    .map((statement) => statement.replace(/\/\/.*$/gm, "").trim())
    .filter((statement) => statement.length > 0);
}

function toText(value, fallback = "") {
  if (value == null) return fallback;
  return String(value);
}

function toNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function toJsonString(value) {
  if (value == null || value === "") return "{}";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function nowIso() {
  return new Date().toISOString();
}

export function normalizeMonthId(value) {
  const text = toText(value).trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}$/.test(text)) return text;
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 7);

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 7);
}

async function applySchema(connection) {
  const schema = fs.readFileSync(SCHEMA_PATH, "utf-8");
  const statements = splitSchemaStatements(schema);

  for (const stmt of statements) {
    await connection.query(stmt);
  }
}

export async function initGraph() {
  if (conn) return conn;

  fs.mkdirSync(path.dirname(PATHS.kuzuDb), { recursive: true });

  db = new kuzu.Database(PATHS.kuzuDb);
  conn = new kuzu.Connection(db);
  await applySchema(conn);
  return conn;
}

export async function query(cypher, params) {
  const connection = await initGraph();

  try {
    if (params) {
      const prepared = await connection.prepare(cypher);
      const result = await connection.execute(prepared, params);
      return await result.getAll();
    }

    const result = await connection.query(cypher);
    return await result.getAll();
  } catch (err) {
    throw attachQueryContext(err, cypher, params);
  }
}

export async function queryOne(cypher, params) {
  const rows = await query(cypher, params);
  return rows[0] ?? null;
}

export async function closeGraph() {
  conn = null;
  if (db) {
    await db.close();
    db = null;
  }
}

export async function clearGraphStorage() {
  await closeGraph();
  fs.rmSync(PATHS.kuzuDb, { recursive: true, force: true });
  fs.rmSync(`${PATHS.kuzuDb}.lock`, { recursive: true, force: true });
  fs.rmSync(`${PATHS.kuzuDb}.wal`, { recursive: true, force: true });
}

export async function listGraphTables() {
  return query("CALL show_tables() RETURN *");
}

export async function ensureTimeNodes(timeValue) {
  const monthId = normalizeMonthId(timeValue);
  if (!monthId) return null;

  const yearId = monthId.slice(0, 4);
  await query(`MERGE (y:Year {id: $yearId})`, { yearId });
  await query(
    `MERGE (m:Month {id: $monthId})
     ON CREATE SET m.year_id = $yearId
     ON MATCH SET m.year_id = $yearId`,
    { monthId, yearId }
  );
  await query(
    `MATCH (y:Year {id: $yearId}), (m:Month {id: $monthId})
     MERGE (y)-[:HAS_MONTH]->(m)`,
    { yearId, monthId }
  );

  return { yearId, monthId };
}

export async function upsertSector({ id, name }) {
  const sectorName = toText(name).trim();
  const sectorId = toText(id || (sectorName ? `sector-${slugify(sectorName)}` : "")).trim();
  if (!sectorId) throw new Error("Sector id or name is required");

  await query(
    `MERGE (s:Sector {id: $id})
     ON CREATE SET s.name = $name
     ON MATCH SET s.name = CASE WHEN $name = '' THEN s.name ELSE $name END`,
    { id: sectorId, name: sectorName }
  );

  return sectorId;
}

export async function upsertEntity({ id, type = "organization", name, role = "company", sector = "", country = "" }) {
  const entityName = toText(name).trim();
  const entityId = toText(id || (entityName ? `org-${slugify(entityName)}` : "")).trim();
  if (!entityId) throw new Error("Entity id or name is required");

  await query(
    `MERGE (e:Entity {id: $id})
     ON CREATE SET e.type = $type, e.name = $name, e.role = $role, e.sector = $sector, e.country = $country
     ON MATCH SET e.type = CASE WHEN $type = '' THEN e.type ELSE $type END,
                  e.name = CASE WHEN $name = '' THEN e.name ELSE $name END,
                  e.role = CASE WHEN $role = '' THEN e.role ELSE $role END,
                  e.sector = CASE WHEN $sector = '' THEN e.sector ELSE $sector END,
                  e.country = CASE WHEN $country = '' THEN e.country ELSE $country END`,
    {
      id: entityId,
      type: toText(type, "organization"),
      name: entityName,
      role: toText(role, "company"),
      sector: toText(sector),
      country: toText(country),
    }
  );

  return entityId;
}

export async function upsertArticle({ id, title = "", source = "", publishedAt = "", url = "", sentiment = 0, createdAt = nowIso() }) {
  const articleId = toText(id).trim();
  if (!articleId) throw new Error("Article id is required");

  await query(
    `MERGE (a:Article {id: $id})
     ON CREATE SET a.title = $title, a.source = $source, a.published_at = $publishedAt, a.url = $url, a.sentiment = $sentiment, a.created_at = $createdAt
     ON MATCH SET a.title = CASE WHEN $title = '' THEN a.title ELSE $title END,
                  a.source = CASE WHEN $source = '' THEN a.source ELSE $source END,
                  a.published_at = CASE WHEN $publishedAt = '' THEN a.published_at ELSE $publishedAt END,
                  a.url = CASE WHEN $url = '' THEN a.url ELSE $url END,
                  a.sentiment = $sentiment`,
    {
      id: articleId,
      title: toText(title),
      source: toText(source),
      publishedAt: toText(publishedAt),
      url: toText(url),
      sentiment: toNumber(sentiment),
      createdAt: toText(createdAt, nowIso()),
    }
  );

  return articleId;
}

export async function upsertEvent({ id, type = "event", actor = "", metrics = {}, time = "", summary = "", articleId = "", createdAt = nowIso() }) {
  const eventId = toText(id).trim();
  if (!eventId) throw new Error("Event id is required");

  await query(
    `MERGE (e:Event {id: $id})
     ON CREATE SET e.type = $type, e.actor = $actor, e.metrics = $metrics, e.time = $time, e.summary = $summary, e.article_id = $articleId, e.created_at = $createdAt
     ON MATCH SET e.type = CASE WHEN $type = '' THEN e.type ELSE $type END,
                  e.actor = CASE WHEN $actor = '' THEN e.actor ELSE $actor END,
                  e.metrics = CASE WHEN $metrics = '' THEN e.metrics ELSE $metrics END,
                  e.time = CASE WHEN $time = '' THEN e.time ELSE $time END,
                  e.summary = CASE WHEN $summary = '' THEN e.summary ELSE $summary END,
                  e.article_id = CASE WHEN $articleId = '' THEN e.article_id ELSE $articleId END`,
    {
      id: eventId,
      type: toText(type, "event"),
      actor: toText(actor),
      metrics: toJsonString(metrics),
      time: toText(time),
      summary: toText(summary),
      articleId: toText(articleId),
      createdAt: toText(createdAt, nowIso()),
    }
  );

  return eventId;
}

export async function upsertRiskSignal({ id, type = "credit_risk", severity = "medium", direction = "negative", entityId = "", eventId = "", time = "", rationale = "", createdAt = nowIso() }) {
  const signalId = toText(id).trim();
  if (!signalId) throw new Error("RiskSignal id is required");

  await query(
    `MERGE (r:RiskSignal {id: $id})
     ON CREATE SET r.type = $type, r.severity = $severity, r.direction = $direction, r.entity_id = $entityId, r.event_id = $eventId, r.time = $time, r.rationale = $rationale, r.created_at = $createdAt
     ON MATCH SET r.type = CASE WHEN $type = '' THEN r.type ELSE $type END,
                  r.severity = CASE WHEN $severity = '' THEN r.severity ELSE $severity END,
                  r.direction = CASE WHEN $direction = '' THEN r.direction ELSE $direction END,
                  r.entity_id = CASE WHEN $entityId = '' THEN r.entity_id ELSE $entityId END,
                  r.event_id = CASE WHEN $eventId = '' THEN r.event_id ELSE $eventId END,
                  r.time = CASE WHEN $time = '' THEN r.time ELSE $time END,
                  r.rationale = CASE WHEN $rationale = '' THEN r.rationale ELSE $rationale END`,
    {
      id: signalId,
      type: toText(type, "credit_risk"),
      severity: toText(severity, "medium"),
      direction: toText(direction, "negative"),
      entityId: toText(entityId),
      eventId: toText(eventId),
      time: toText(time),
      rationale: toText(rationale),
      createdAt: toText(createdAt, nowIso()),
    }
  );

  return signalId;
}

export async function upsertEmbeddingPointer({ id, articleId, lanceTable = "news", lanceKey = "", createdAt = nowIso() }) {
  const pointerId = toText(id).trim();
  if (!pointerId) throw new Error("EmbeddingPointer id is required");

  await query(
    `MERGE (p:EmbeddingPointer {id: $id})
     ON CREATE SET p.article_id = $articleId, p.lance_table = $lanceTable, p.lance_key = $lanceKey, p.created_at = $createdAt
     ON MATCH SET p.article_id = CASE WHEN $articleId = '' THEN p.article_id ELSE $articleId END,
                  p.lance_table = CASE WHEN $lanceTable = '' THEN p.lance_table ELSE $lanceTable END,
                  p.lance_key = CASE WHEN $lanceKey = '' THEN p.lance_key ELSE $lanceKey END`,
    {
      id: pointerId,
      articleId: toText(articleId),
      lanceTable: toText(lanceTable, "news"),
      lanceKey: toText(lanceKey),
      createdAt: toText(createdAt, nowIso()),
    }
  );

  return pointerId;
}

export async function linkEntityToEvent(entityId, eventId) {
  if (!entityId || !eventId) return;
  await query(
    `MATCH (e:Entity {id: $entityId}), (evt:Event {id: $eventId})
     MERGE (e)-[:INVOLVED_IN]->(evt)`,
    { entityId, eventId }
  );
}

export async function linkEventToArticle(eventId, articleId) {
  if (!eventId || !articleId) return;
  await query(
    `MATCH (evt:Event {id: $eventId}), (a:Article {id: $articleId})
     MERGE (evt)-[:FROM_ARTICLE]->(a)`,
    { eventId, articleId }
  );
}

export async function linkRiskToEvent(eventId, signalId) {
  if (!eventId || !signalId) return;
  await query(
    `MATCH (evt:Event {id: $eventId}), (r:RiskSignal {id: $signalId})
     MERGE (evt)-[:DERIVED_RISK]->(r)`,
    { eventId, signalId }
  );
}

export async function linkRiskToEntity(signalId, entityId) {
  if (!signalId || !entityId) return;
  await query(
    `MATCH (r:RiskSignal {id: $signalId}), (e:Entity {id: $entityId})
     MERGE (r)-[:BELONGS_TO]->(e)`,
    { signalId, entityId }
  );
}

export async function linkEventToMonth(eventId, monthId) {
  if (!eventId || !monthId) return;
  await query(
    `MATCH (evt:Event {id: $eventId}), (m:Month {id: $monthId})
     MERGE (evt)-[:EVENT_IN_MONTH]->(m)`,
    { eventId, monthId }
  );
}

export async function linkRiskToMonth(signalId, monthId) {
  if (!signalId || !monthId) return;
  await query(
    `MATCH (r:RiskSignal {id: $signalId}), (m:Month {id: $monthId})
     MERGE (r)-[:SIGNAL_IN_MONTH]->(m)`,
    { signalId, monthId }
  );
}

export async function linkEntityToSector(entityId, sectorId) {
  if (!entityId || !sectorId) return;
  await query(
    `MATCH (e:Entity {id: $entityId}), (s:Sector {id: $sectorId})
     MERGE (e)-[:IN_SECTOR]->(s)`,
    { entityId, sectorId }
  );
}

export async function linkArticleToEntity(articleId, entityId) {
  if (!articleId || !entityId) return;
  await query(
    `MATCH (a:Article {id: $articleId}), (e:Entity {id: $entityId})
     MERGE (a)-[:MENTIONS]->(e)`,
    { articleId, entityId }
  );
}

export async function linkEntityAffiliation(personId, companyId, role = "") {
  if (!personId || !companyId) return;
  await query(
    `MATCH (p:Entity {id: $personId}), (c:Entity {id: $companyId})
     MERGE (p)-[r:AFFILIATED_WITH]->(c)
     ON CREATE SET r.role = $role
     ON MATCH SET r.role = CASE WHEN $role = '' THEN r.role ELSE $role END`,
    { personId, companyId, role }
  );
}

export async function linkArticleToEmbedding(articleId, pointerId) {
  if (!articleId || !pointerId) return;
  await query(
    `MATCH (a:Article {id: $articleId}), (p:EmbeddingPointer {id: $pointerId})
     MERGE (a)-[:HAS_EMBEDDING]->(p)`,
    { articleId, pointerId }
  );
}