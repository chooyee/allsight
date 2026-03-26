import fs from "fs";
import path from "path";
import * as lancedb from "@lancedb/lancedb";
import { PATHS, slugify } from "../utils/config.js";
import { serializeFrontmatter } from "../utils/frontmatter.js";
import {
  findCrossBankOverlap,
  getBankSupervisoryAlerts,
  getNewsMemoryPointers,
  listInstitutions,
  listBorrowerSignalTimeline,
  listNewsMemoryPointers,
} from "../graph/graphQueries.js";

let lanceConnection = null;
let newsTable = null;

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function writeViewFile(filePath, meta, body) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, serializeFrontmatter(meta, body), "utf-8");
  return filePath;
}

async function initLance() {
  if (newsTable) return newsTable;
  lanceConnection = await lancedb.connect(PATHS.lanceDb);
  const tables = await lanceConnection.tableNames();
  if (!tables.includes("news_events")) {
    return null;
  }
  newsTable = await lanceConnection.openTable("news_events");
  return newsTable;
}

function escapeSqlString(value = "") {
  return String(value).replace(/'/g, "''");
}

async function getLanceExcerptByEventId(eventId) {
  const table = await initLance();
  if (!table || !eventId) return null;

  try {
    const rows = await table
      .query()
      .where(`event_id = '${escapeSqlString(eventId)}'`)
      .limit(1)
      .toArray();
    const text = rows?.[0]?.text;
    if (!text) return null;
    return text.length > 260 ? `${text.slice(0, 260)}...` : text;
  } catch {
    return null;
  }
}

async function projectBankAlertViews() {
  const institutions = await listInstitutions();
  const outputPaths = [];

  for (const institution of institutions) {
    const bankName = institution.name;
    const bankSlug = slugify(bankName);
    const alerts = await getBankSupervisoryAlerts(bankName);

    const sections = [];
    for (const alert of alerts) {
      const pointers = alert.event_id ? await getNewsMemoryPointers(alert.event_id) : [];
      const pointerRef = pointers[0]
        ? `${pointers[0].lance_table}:${pointers[0].lance_key}`
        : "none";
      const excerpt = alert.event_id ? await getLanceExcerptByEventId(alert.event_id) : null;

      sections.push(
        `### ${alert.id || "alert"}\n` +
        `- Identity: bank=${alert.bank}; borrower=${alert.borrower}; alert_id=${alert.id}; event_id=${alert.event_id || "unknown"}\n` +
        `- Relationship: Institution(${alert.bank}) -> HAS_ALERT -> Alert(${alert.id}) -> ALERT_ON_BORROWER -> Borrower(${alert.borrower})` +
        `${alert.event_id ? ` -> ALERT_FROM_NEWS -> NewsEvent(${alert.event_id})` : ""}\n` +
        `- Action: alert_created\n` +
        `- Consequence/Impact: ${alert.consequence || "supervisor_review_required"}; risk_score=${Number(alert.risk_score || 0).toFixed(4)}; summary=${alert.impact_summary || "n/a"}\n` +
        `- LanceDB Pointer: ${pointerRef}\n` +
        `${excerpt ? `- LanceDB Excerpt: ${excerpt}\n` : ""}`
      );
    }

    const body =
      `# Bank Alert Projection\n\n` +
      `## Identity\n` +
      `Bank: ${bankName}\n\n` +
      `## Relationship\n` +
      `Alerts are projected from graph state for institution-linked supervisory alerts.\n\n` +
      `## Action\n` +
      `Projection refresh generated from graph-first risk state.\n\n` +
      `## Consequence / Impact\n` +
      `${alerts.length} alert(s) currently linked to ${bankName}.\n\n` +
      `## Alert Records\n\n` +
      `${sections.length ? sections.join("\n") : "No alerts currently projected."}\n`;

    const meta = {
      projection_type: "bank_alerts",
      bank_name: bankName,
      generated_at: new Date().toISOString(),
      source_graph: "kuzu",
      source_lancedb: "news_events",
      record_count: alerts.length,
    };

    const targetPath = path.join(PATHS.vault, "views", "banks", bankSlug, "alerts.md");
    outputPaths.push(writeViewFile(targetPath, meta, body));
  }

  return outputPaths;
}

async function projectBorrowerTimelineViews() {
  const rows = await listBorrowerSignalTimeline(2000);
  const byBorrower = new Map();
  for (const row of rows) {
    const key = row.borrower_id || slugify(row.borrower || "unknown");
    if (!byBorrower.has(key)) byBorrower.set(key, []);
    byBorrower.get(key).push(row);
  }

  const outputPaths = [];
  for (const [borrowerId, signals] of byBorrower.entries()) {
    const borrowerName = signals[0]?.borrower || borrowerId;
    const borrowerSlug = slugify(borrowerName);
    const entries = [];

    for (const signal of signals) {
      const pointers = signal.event_id ? await getNewsMemoryPointers(signal.event_id) : [];
      const pointerRef = pointers[0]
        ? `${pointers[0].lance_table}:${pointers[0].lance_key}`
        : "none";
      entries.push(
        `### ${signal.signal_id}\n` +
        `- Identity: borrower=${signal.borrower}; bank=${signal.bank}; signal_id=${signal.signal_id}; event_id=${signal.event_id || "unknown"}\n` +
        `- Relationship: Borrower(${signal.borrower}) -> HAS_SIGNAL -> Signal(${signal.signal_id})` +
        `${signal.event_id ? ` -> SIGNAL_FROM_NEWS -> NewsEvent(${signal.event_id})` : ""}\n` +
        `- Action: ${signal.action || "news_signal_appended"}\n` +
        `- Consequence/Impact: ${signal.consequence || "borrower_timeline_updated"}; summary=${signal.impact_summary || "n/a"}\n` +
        `- LanceDB Pointer: ${pointerRef}\n`
      );
    }

    const body =
      `# Borrower Timeline Projection\n\n` +
      `## Identity\n` +
      `Borrower: ${borrowerName}\n\n` +
      `## Relationship\n` +
      `Signals are linked from borrower to news events and source institutions.\n\n` +
      `## Action\n` +
      `Projection refresh generated from borrower signal graph edges.\n\n` +
      `## Consequence / Impact\n` +
      `${signals.length} signal record(s) currently projected for ${borrowerName}.\n\n` +
      `## Signal Records\n\n` +
      `${entries.join("\n")}\n`;

    const meta = {
      projection_type: "borrower_timeline",
      borrower_id: borrowerId,
      borrower_name: borrowerName,
      generated_at: new Date().toISOString(),
      source_graph: "kuzu",
      source_lancedb: "news_events",
      record_count: signals.length,
    };

    const targetPath = path.join(PATHS.vault, "views", "borrowers", borrowerSlug, "timeline.md");
    outputPaths.push(writeViewFile(targetPath, meta, body));
  }

  return outputPaths;
}

async function projectSystemViews() {
  const [overlapRows, pointerRows] = await Promise.all([
    findCrossBankOverlap(),
    listNewsMemoryPointers(300),
  ]);

  const overlapBody =
    `# Cross-Bank Overlap Projection\n\n` +
    `## Identity\n` +
    `System-wide shared borrower exposures.\n\n` +
    `## Relationship\n` +
    `Institution -> EXPOSED_TO_BORROWER -> Borrower <- EXPOSED_TO_BORROWER <- Institution.\n\n` +
    `## Action\n` +
    `overlap_detected\n\n` +
    `## Consequence / Impact\n` +
    `Shared borrower exposure pathways that can propagate stress across institutions.\n\n` +
    `## Overlap Records\n\n` +
    `${overlapRows.length
      ? overlapRows
          .map(
            (row) =>
              `- Identity: borrower=${row.borrower}; banks=${row.bank1},${row.bank2}\n` +
              `  Relationship: ${row.bank1} <-> ${row.borrower} <-> ${row.bank2}\n` +
              `  Action: overlap_detected\n` +
              `  Consequence/Impact: exposure1=${Number(row.exposure1 || 0).toFixed(2)}; exposure2=${Number(row.exposure2 || 0).toFixed(2)}`
          )
          .join("\n")
      : "No overlap records found."}\n`;

  const overlapMeta = {
    projection_type: "system_cross_bank_overlap",
    generated_at: new Date().toISOString(),
    source_graph: "kuzu",
    record_count: overlapRows.length,
  };

  const pointerBody =
    `# News Memory Pointer Projection\n\n` +
    `## Identity\n` +
    `News events and their memory pointers.\n\n` +
    `## Relationship\n` +
    `NewsEvent -> HAS_MEMORY_POINTER -> NewsMemoryPointer.\n\n` +
    `## Action\n` +
    `memory_pointer_registered\n\n` +
    `## Consequence / Impact\n` +
    `Provides deterministic mapping from graph evidence to LanceDB record keys.\n\n` +
    `## Pointer Records\n\n` +
    `${pointerRows.length
      ? pointerRows
          .map(
            (row) =>
              `- Identity: event_id=${row.event_id}; pointer_id=${row.pointer_id}\n` +
              `  Relationship: NewsEvent(${row.event_id}) -> NewsMemoryPointer(${row.pointer_id})\n` +
              `  Action: memory_pointer_registered\n` +
              `  Consequence/Impact: ${row.lance_table}:${row.lance_key}`
          )
          .join("\n")
      : "No memory pointers found."}\n`;

  const pointerMeta = {
    projection_type: "system_news_memory_pointers",
    generated_at: new Date().toISOString(),
    source_graph: "kuzu",
    source_lancedb: "news_events",
    record_count: pointerRows.length,
  };

  const overlapPath = writeViewFile(
    path.join(PATHS.vault, "views", "system", "cross-bank-overlap.md"),
    overlapMeta,
    overlapBody
  );
  const pointerPath = writeViewFile(
    path.join(PATHS.vault, "views", "system", "news-memory-pointers.md"),
    pointerMeta,
    pointerBody
  );

  return [overlapPath, pointerPath];
}

export async function rebuildVaultViews() {
  const [bankPaths, borrowerPaths, systemPaths] = await Promise.all([
    projectBankAlertViews(),
    projectBorrowerTimelineViews(),
    projectSystemViews(),
  ]);

  return {
    generated_at: new Date().toISOString(),
    bank_views: bankPaths.length,
    borrower_views: borrowerPaths.length,
    system_views: systemPaths.length,
    files: [...bankPaths, ...borrowerPaths, ...systemPaths],
  };
}

