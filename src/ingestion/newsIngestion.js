import { v4 as uuidv4 } from "uuid";
import fs from "fs";
import path from "path";
import * as lancedb from "@lancedb/lancedb";
import { PATHS, RISK } from "../utils/config.js";
import {
  ensureTimeNodes,
  initGraph,
  linkArticleToEntity,
  linkEntityAffiliation,
  linkEntityToEvent,
  linkEntityToSector,
  linkEventToArticle,
  linkEventToMonth,
  upsertArticle,
  upsertEntity,
  upsertEvent,
  upsertSector,
} from "../graph/graphClient.js";
import { embed } from "./embeddingClient.js";
import { extractArticleModel } from "./entityExtractor.js";
import { findExposedBanks, recordEmbeddingPointer } from "../graph/graphQueries.js";
import { evaluateRisk } from "../risk/riskEngine.js";

const LLM_LOG_DIR = path.join(PATHS.root, "log");

function llmLog(articleId, label, data) {
  const date = new Date().toISOString().slice(0, 10);
  const filePath = path.join(LLM_LOG_DIR, `llm_log_${date}.log`);
  if (!fs.existsSync(LLM_LOG_DIR)) fs.mkdirSync(LLM_LOG_DIR, { recursive: true });
  const line = `${new Date().toISOString()} [${articleId}] [${label}]\n${JSON.stringify(data, null, 2)}\n\n`;
  fs.appendFileSync(filePath, line, "utf-8");
}

let lanceConnection = null;
let newsTable = null;

function createArticleId() {
  return `article-${uuidv4().slice(0, 8)}`;
}

function createEventId(articleId, event, index) {
  return `${event.id || `evt-${event.type}-${index + 1}`}-${articleId.slice(-8)}`;
}

async function initLance() {
  if (newsTable) return newsTable;

  lanceConnection = await lancedb.connect(PATHS.lanceDb);
  const tables = await lanceConnection.tableNames();

  if (tables.includes("news_events")) {
    newsTable = await lanceConnection.openTable("news_events");
  }

  return newsTable;
}

async function storeEmbeddingRecord(record) {
  if (newsTable) {
    await newsTable.add([record]);
  } else {
    newsTable = await lanceConnection.createTable("news_events", [record]);
  }
}

async function upsertExtractedEntities(articleId, entities) {
  const entityByName = new Map();
  for (const entity of entities) {
    await upsertEntity({
      id: entity.id,
      name: entity.name,
      type: entity.type,
      role: entity.role,
      sector: entity.sector,
      country: entity.country,
    });
    await linkArticleToEntity(articleId, entity.id);
    entityByName.set(entity.name.trim().toLowerCase(), entity);

    if (entity.sector) {
      const sectorId = await upsertSector({ name: entity.sector });
      await linkEntityToSector(entity.id, sectorId);
    }
  }

  // Link person → company affiliations
  for (const entity of entities) {
    if (!Array.isArray(entity.affiliations)) continue;
    for (const affiliation of entity.affiliations) {
      const companyEntity = entityByName.get(affiliation.company.trim().toLowerCase());
      if (!companyEntity) continue;
      await linkEntityAffiliation(entity.id, companyEntity.id, affiliation.role);
    }
  }
}

async function upsertExtractedEvents(articleId, article, analysis) {
  const persisted = [];

  for (const [index, event] of analysis.events.entries()) {
    const eventId = createEventId(articleId, event, index);
    const fallbackTime = article.date ? article.date.slice(0, 7) : "";
    const eventTime = event.time || fallbackTime;

    await upsertEvent({
      id: eventId,
      type: event.type,
      actor: event.actor,
      metrics: event.metrics,
      time: eventTime,
      summary: event.summary,
      articleId,
    });
    await linkEventToArticle(eventId, articleId);

    if (event.actor) {
      await linkEntityToEvent(event.actor, eventId);
    }

    for (const entityId of event.related_entity_ids || []) {
      await linkEntityToEvent(entityId, eventId);
    }

    const timeNodes = await ensureTimeNodes(eventTime);
    if (timeNodes?.monthId) {
      await linkEventToMonth(eventId, timeNodes.monthId);
    }

    persisted.push({
      ...event,
      id: eventId,
      month_id: timeNodes?.monthId || "",
    });
  }

  return persisted;
}

export async function ingestNews(article) {
  await initGraph();
  await initLance();

  const articleId = createArticleId();
  const fullText = `${article.title}\n\n${article.body}`;
  const analysis = await extractArticleModel(fullText);
  const sentimentScore = article.sentiment_score ?? analysis?.sentiment?.score ?? RISK.defaultSentiment;

  console.log(`[ingest] Processing article ${articleId}: "${article.title}"`);

  const vector = await embed(fullText);
  const record = {
    event_id: articleId,
    title: article.title,
    source: article.source,
    date: article.date,
    url: article.url,
    text: fullText,
    vector,
  };
  await storeEmbeddingRecord(record);

  await upsertArticle({
    id: articleId,
    title: article.title,
    source: article.source,
    publishedAt: article.date,
    url: article.url,
    sentiment: sentimentScore,
  });

  const pointerId = `ptr-${articleId}`;
  await recordEmbeddingPointer({
    articleId,
    pointerId,
    lanceTable: "news_events",
    lanceKey: articleId,
  });

  await upsertExtractedEntities(articleId, analysis.entities);
  const events = await upsertExtractedEvents(articleId, article, analysis);

  const matchedBorrowers = analysis.matchedBorrowers;
  const exposedBanks = [];
  for (const borrower of matchedBorrowers) {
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

  const ingestionResult = {
    articleId,
    eventId: events[0]?.id || null,
    eventIds: events.map((event) => event.id),
    pointerId,
    sentimentScore,
    matchedBorrowers,
    exposedBanks,
    entities: analysis.entities,
    events,
  };

  // Create RiskSignal nodes and link them: Entity → Event → RiskSignal → Month
  const alerts = await evaluateRisk(ingestionResult, article);

  llmLog(articleId, "ARTICLE_MODEL", {
    article: { title: article.title, source: article.source, date: article.date, url: article.url },
    sentiment: analysis.sentiment,
    entities: analysis.entities,
    events,
    matchedBorrowers,
    exposedBanks,
    alerts,
  });

  return { ...ingestionResult, alerts };
}

export async function searchSimilarNews(text, limit = 5, options = {}) {
  await initLance();
  if (!newsTable) return [];

  const vector = await embed(text);
  const results = await newsTable.search(vector).limit(limit).toArray();

  return results
    .filter((result) => !options.excludeEventId || result.event_id !== options.excludeEventId)
    .map((result) => ({
      event_id: result.event_id,
      title: result.title,
      source: result.source,
      date: result.date,
      url: result.url,
      text: result.text,
      score: result._distance,
    }));
}