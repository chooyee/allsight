import {
  ensureTimeNodes,
  initGraph,
  linkArticleToEntity,
  linkEntityToEvent,
  linkEventToArticle,
  linkEventToMonth,
  upsertArticle,
  upsertEntity,
  upsertEvent,
} from "./graphClient.js";
import { slugify } from "../utils/config.js";
import { crawlError, crawlLog } from "../utils/crawlLogger.js";

function buildEntityId(prefix, name) {
  return `${prefix}-${slugify(name)}`;
}

function buildOsintArticleId(targetBank, sourceUrl) {
  const sourceSlug = slugify(sourceUrl || "osint").slice(0, 48) || "osint";
  return `article-osint-${slugify(targetBank)}-${sourceSlug}`;
}

function buildOsintEventId(kind, targetBank, label, index) {
  return `evt-${kind}-${slugify(targetBank)}-${slugify(label).slice(0, 32)}-${index}`;
}

async function writeOsintEvent({ targetBank, articleId, kind, summary, time, entities, metrics = {} }) {
  const bankId = buildEntityId("org", targetBank);
  const eventId = buildOsintEventId(kind, targetBank, summary, Date.now());
  const timeNodes = await ensureTimeNodes(time);

  await upsertEvent({
    id: eventId,
    type: kind,
    actor: bankId,
    metrics,
    time: timeNodes?.monthId || "",
    summary,
    articleId,
  });
  await linkEntityToEvent(bankId, eventId);
  await linkEventToArticle(eventId, articleId);

  if (timeNodes?.monthId) {
    await linkEventToMonth(eventId, timeNodes.monthId);
  }

  for (const entityId of entities) {
    await linkEntityToEvent(entityId, eventId);
  }

  return eventId;
}

export async function storeOsintIntel(targetBank, intel, sourceUrl = "") {
  await initGraph();

  const now = new Date().toISOString();
  const monthId = now.slice(0, 7);
  const bankId = buildEntityId("org", targetBank);
  const articleId = buildOsintArticleId(targetBank, sourceUrl);

  await upsertEntity({
    id: bankId,
    name: targetBank,
    type: "organization",
    role: "bank",
  });

  await upsertArticle({
    id: articleId,
    title: `OSINT profile update for ${targetBank}`,
    source: sourceUrl ? new URL(sourceUrl).hostname : "osint",
    publishedAt: now.slice(0, 10),
    url: sourceUrl,
    sentiment: 0,
  });

  const createdEntityIds = [];

  for (const person of intel.personnel || []) {
    if (!person?.name) continue;
    const entityId = buildEntityId("person", person.name);
    try {
      await upsertEntity({
        id: entityId,
        name: person.name,
        type: "person",
        role: person.role || "person",
      });
      await linkArticleToEntity(articleId, entityId);
      await writeOsintEvent({
        targetBank,
        articleId,
        kind: "personnel_update",
        summary: `${targetBank} personnel: ${person.name}${person.role ? ` (${person.role})` : ""}`,
        time: monthId,
        entities: [entityId],
        metrics: { source: "osint", context: person.context || "" },
      });
      createdEntityIds.push(entityId);
    } catch (error) {
      crawlError("osintGraphWriter", `Failed to write personnel ${person.name}`, { message: error.message });
    }
  }

  for (const partner of intel.partners || []) {
    if (!partner?.name) continue;
    const entityId = buildEntityId("org", partner.name);
    try {
      await upsertEntity({
        id: entityId,
        name: partner.name,
        type: "organization",
        role: "company",
      });
      await linkArticleToEntity(articleId, entityId);
      await writeOsintEvent({
        targetBank,
        articleId,
        kind: "partnership_update",
        summary: `${targetBank} partner: ${partner.name}`,
        time: monthId,
        entities: [entityId],
        metrics: { source: "osint", relationship: partner.relationship || "", context: partner.context || "" },
      });
      createdEntityIds.push(entityId);
    } catch (error) {
      crawlError("osintGraphWriter", `Failed to write partner ${partner.name}`, { message: error.message });
    }
  }

  for (const subsidiary of intel.subsidiaries || []) {
    if (!subsidiary?.name) continue;
    const entityId = buildEntityId("org", subsidiary.name);
    try {
      await upsertEntity({
        id: entityId,
        name: subsidiary.name,
        type: "organization",
        role: subsidiary.type || "company",
      });
      await linkArticleToEntity(articleId, entityId);
      await writeOsintEvent({
        targetBank,
        articleId,
        kind: "subsidiary_update",
        summary: `${targetBank} subsidiary: ${subsidiary.name}`,
        time: monthId,
        entities: [entityId],
        metrics: { source: "osint", entity_type: subsidiary.type || "", context: subsidiary.context || "" },
      });
      createdEntityIds.push(entityId);
    } catch (error) {
      crawlError("osintGraphWriter", `Failed to write subsidiary ${subsidiary.name}`, { message: error.message });
    }
  }

  for (const event of intel.events || []) {
    try {
      await writeOsintEvent({
        targetBank,
        articleId,
        kind: event.type || "osint_event",
        summary: event.summary || `OSINT event for ${targetBank}`,
        time: monthId,
        entities: [],
        metrics: { source: "osint", source_url: sourceUrl },
      });
    } catch (error) {
      crawlError("osintGraphWriter", `Failed to write event ${event?.type || "osint_event"}`, { message: error.message });
    }
  }

  const total = (intel.personnel || []).length + (intel.partners || []).length + (intel.subsidiaries || []).length + (intel.events || []).length;
  crawlLog("osintGraphWriter", `Stored ${total} OSINT records for ${targetBank}`, { articleId, linkedEntities: createdEntityIds.length });
  return { stored: total, articleId, entityId: bankId };
}