import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { bootstrapBank } from "../bootstrap/bootstrapBank.js";
import { syncVaultToGraph } from "../bootstrap/syncVault.js";
import { initGraph, closeGraph } from "../graph/graphClient.js";
import {
  deleteAllNewsData,
  getCausationChain,
  getCausationPath,
  getEmergingRisks,
  getEntityDetail,
  getEntityRelated,
  getEntityRiskTrends,
  getGraphExploration,
  getGraphSnapshot,
  getMetricTrends,
  getNewsEventDetail,
  getNodeNeighborhood,
  getRiskSignals,
  getRiskTrends,
  getSystemRiskTrends,
  listEntities,
  runReadOnlyGraphQuery,
} from "../graph/graphQueries.js";
import { investigateArticle, investigateBorrower, runGraphRagAlertFlow } from "../rag/graphRag.js";
import { evaluateRisk } from "../risk/riskEngine.js";
import { getBankDetail, getDashboardSummary, getHeatmapSummary } from "./dashboardData.js";
import { getCrawlJobStatus, startCrawlJob, getOsintJobStatus, startOsintJob } from "./crawlJobs.js";
import { crawlLog, crawlWarn, crawlError } from "../utils/crawlLogger.js";
import { chatWithGraph } from "./llmService.js";
import { swaggerUi, swaggerSpec } from "./swagger.js";
import { rebuildVaultViews } from "../projection/vaultProjector.js";
import { addEntityAlias, listEntityAliasGroups } from "../utils/entityAliases.js";
import { fullResetAllData } from "../storage/resetService.js";
import { getMacroStressOverview } from "../macro/macroStressMonitor.js";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, "../../public");

function normalizeBootstrapPayload(payload) {
  return {
    bank_name: payload.bank_name,
    sectors: (payload.sectors || []).map((sector) => ({
      name: sector.name,
      exposure: Number(sector.exposure),
      risk_weight: sector.risk_weight == null || sector.risk_weight === "" ? 1 : Number(sector.risk_weight),
      pillar3_reference: sector.pillar3_reference || undefined,
    })),
    borrowers: (payload.borrowers || []).map((borrower) => ({
      name: borrower.name,
      sector: borrower.sector,
      exposure: Number(borrower.exposure),
      facility_type: borrower.facility_type || undefined,
      pillar3_reference: borrower.pillar3_reference || undefined,
      risk_rating: borrower.risk_rating || undefined,
      country: borrower.country || undefined,
    })),
  };
}

function validateBootstrapPayload(payload) {
  if (!payload.bank_name || !payload.bank_name.trim()) {
    return "bank_name is required";
  }
  if (!Array.isArray(payload.sectors) || payload.sectors.length === 0) {
    return "at least one sector is required";
  }
  return null;
}

export function createApp() {
  const app = express();

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));
  app.use(express.static(publicDir));

  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

  app.get("/api/health", async (_req, res) => {
    await initGraph();
    res.json({ ok: true, crawl: getCrawlJobStatus() });
  });

  app.get("/api/dashboard/summary", async (_req, res, next) => {
    try {
      await initGraph();
      res.json(await getDashboardSummary());
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/dashboard/graph", async (_req, res, next) => {
    try {
      await initGraph();
      res.json(await getGraphSnapshot());
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/dashboard/banks/:bankName", async (req, res, next) => {
    try {
      await initGraph();
      res.json(await getBankDetail(req.params.bankName));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/dashboard/nodes/:nodeId", async (req, res, next) => {
    try {
      await initGraph();
      res.json(await getNodeNeighborhood(req.params.nodeId));
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/kuzu/query", async (req, res, next) => {
    try {
      await initGraph();
      res.json({ rows: await runReadOnlyGraphQuery(req.body.query || "MATCH (n) RETURN n LIMIT 25") });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/chat/graph", async (req, res, next) => {
    try {
      const message = String(req.body.message || "").trim();
      if (!message) {
        res.status(400).json({ error: "message is required" });
        return;
      }

      await initGraph();
      res.json(await chatWithGraph({ message, history: req.body.history || [] }));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/crawl/status", (_req, res) => {
    res.json(getCrawlJobStatus());
  });

  app.post("/api/crawl/start", async (req, res, next) => {
    try {
      crawlLog("server", "POST /api/crawl/start — raw request body", req.body);
      const startUrls = Array.isArray(req.body.startUrls) && req.body.startUrls.length > 0
        ? req.body.startUrls
        : ["https://theedgemarkets.com"];
      const maxSteps = Number(req.body.maxSteps || 12);
      const delayMs = Number(req.body.delayMs || 800);
      crawlLog("server", "Resolved crawl config", { startUrls, maxSteps, delayMs });
      const result = await startCrawlJob({ startUrls, maxSteps, delayMs });
      crawlLog("server", "startCrawlJob returned (202 Accepted)", result);
      res.status(202).json(result);
    } catch (error) {
      if (error.message.includes("already running")) {
        crawlWarn("server", "Crawl rejected — job already running", error.message);
        res.status(409).json({ error: error.message });
        return;
      }
      crawlError("server", "Crawl start failed", { message: error.message, stack: error.stack });
      next(error);
    }
  });

  app.get("/api/osint/status", (_req, res) => {
    res.json(getOsintJobStatus());
  });

  app.post("/api/osint/start", async (req, res, next) => {
    try {
      crawlLog("server", "POST /api/osint/start — raw request body", req.body);
      const targetBank = String(req.body.targetBank || "").trim();
      if (!targetBank) {
        res.status(400).json({ error: "targetBank is required" });
        return;
      }
      const startUrls = Array.isArray(req.body.startUrls) && req.body.startUrls.length > 0
        ? req.body.startUrls
        : ["https://theedgemarkets.com"];
      const maxSteps = Number(req.body.maxSteps || 12);
      const delayMs = Number(req.body.delayMs || 800);
      crawlLog("server", "Resolved OSINT config", { targetBank, startUrls, maxSteps, delayMs });
      const result = await startOsintJob({ targetBank, startUrls, maxSteps, delayMs });
      res.status(202).json(result);
    } catch (error) {
      if (error.message.includes("already running")) {
        res.status(409).json({ error: error.message });
        return;
      }
      crawlError("server", "OSINT start failed", { message: error.message, stack: error.stack });
      next(error);
    }
  });

  app.post("/api/sync/vault-to-graph", async (_req, res, next) => {
    try {
      await initGraph();
      const result = await syncVaultToGraph();
      res.json({ ok: true, ...result });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/projection/rebuild", async (_req, res, next) => {
    try {
      await initGraph();
      const result = await rebuildVaultViews();
      res.json({ ok: true, ...result });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/bootstrap", async (req, res, next) => {
    try {
      const error = validateBootstrapPayload(req.body);
      if (error) {
        res.status(400).json({ error });
        return;
      }

      const payload = normalizeBootstrapPayload(req.body);
      await bootstrapBank(payload);
      res.status(201).json({ ok: true, bank: payload.bank_name });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/news/ingest", async (req, res, next) => {
    try {
      const article = {
        title: req.body.title,
        body: req.body.body,
        source: req.body.source,
        date: req.body.date,
        url: req.body.url,
        sentiment_score: req.body.sentiment_score == null || req.body.sentiment_score === ""
          ? undefined
          : Number(req.body.sentiment_score),
      };

      if (!article.title || !article.body || !article.source || !article.date || !article.url) {
        res.status(400).json({ error: "title, body, source, date, and url are required" });
        return;
      }

      const { ingestionResult, investigation } = await runGraphRagAlertFlow(article);
      const alerts = await evaluateRisk(ingestionResult, article, investigation);

      res.status(201).json({
        ok: true,
        ingestionResult,
        investigation,
        alerts,
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/investigations/article", async (req, res, next) => {
    try {
      const article = {
        title: req.body.title,
        body: req.body.body,
        source: req.body.source || "manual-review",
        date: req.body.date || new Date().toISOString().slice(0, 10),
        url: req.body.url || "about:blank",
      };

      if (!article.title || !article.body) {
        res.status(400).json({ error: "title and body are required" });
        return;
      }

      res.json(await investigateArticle(article));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/investigations/borrowers/:borrowerName", async (req, res, next) => {
    try {
      res.json(await investigateBorrower(req.params.borrowerName));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/entities", async (req, res, next) => {
    try {
      await initGraph();
      res.json(await listEntities({
        role: req.query.role || "",
        type: req.query.type || "",
        sector: req.query.sector || "",
      }));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/entity-aliases", (_req, res, next) => {
    try {
      res.json(listEntityAliasGroups());
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/entity-aliases", (req, res, next) => {
    try {
      const canonical = String(req.body.canonical || "").trim();
      const alias = String(req.body.alias || "").trim();
      if (!canonical || !alias) {
        res.status(400).json({ error: "canonical and alias are required" });
        return;
      }

      const group = addEntityAlias(canonical, alias);
      res.status(201).json({ ok: true, group, groups: listEntityAliasGroups() });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/entities/:entityId", async (req, res, next) => {
    try {
      await initGraph();
      const detail = await getEntityDetail(req.params.entityId);
      if (!detail) {
        res.status(404).json({ error: "Entity not found" });
        return;
      }
      res.json(detail);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/entities/:entityId/signals", async (req, res, next) => {
    try {
      await initGraph();
      res.json(await getRiskSignals({
        entity: req.params.entityId,
        type: req.query.type || "",
        severity: req.query.severity || "",
        from: req.query.from || "",
        to: req.query.to || "",
      }));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/risk/trends", async (req, res, next) => {
    try {
      await initGraph();
      const entity = String(req.query.entity || "").trim();
      const type = String(req.query.type || "").trim();
      if (!entity || !type) {
        res.status(400).json({ error: "entity and type are required" });
        return;
      }
      res.json(await getRiskTrends(entity, type, req.query.from || "", req.query.to || ""));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/metrics/trends", async (req, res, next) => {
    try {
      await initGraph();
      const entity = String(req.query.entity || "").trim();
      const metric = String(req.query.metric || "").trim();
      if (!entity || !metric) {
        res.status(400).json({ error: "entity and metric are required" });
        return;
      }
      res.json(await getMetricTrends(entity, metric, req.query.from || "", req.query.to || ""));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/graph/explore", async (req, res, next) => {
    try {
      await initGraph();
      const entry = String(req.query.entry || "entity").trim();
      const id = String(req.query.id || "").trim();
      if (!id) {
        res.status(400).json({ error: "id is required" });
        return;
      }
      res.json(await getGraphExploration({
        entry,
        id,
        depth: Number(req.query.depth || 2),
      }));
    } catch (error) {
      next(error);
    }
  });

  // ── V2 API Routes ──

  app.get("/api/v2/causation/:entityId", async (req, res, next) => {
    try {
      await initGraph();
      res.json(await getCausationChain(req.params.entityId, {
        from: req.query.from || "",
        to: req.query.to || "",
        type: req.query.type || "",
      }));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/v2/causation-path/:riskSignalId", async (req, res, next) => {
    try {
      await initGraph();
      const row = await getCausationPath(req.params.riskSignalId);
      if (!row) return res.status(404).json({ error: "Risk signal not found" });
      res.json({
        signal: { id: row.risk_id, type: row.risk_type, severity: row.severity, direction: row.direction, rationale: row.rationale, month: row.month_id },
        event: row.event_id ? { id: row.event_id, type: row.event_type, summary: row.event_summary } : null,
        article: row.article_id ? { id: row.article_id, title: row.article_title, source: row.article_source, url: row.article_url, published_at: row.article_published_at } : null,
        entities: [{ id: row.entity_id, name: row.entity_name, role: row.entity_role }],
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/v2/heatmap", async (req, res, next) => {
    try {
      await initGraph();
      res.json(await getHeatmapSummary(req.query.from || "", req.query.to || ""));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/v2/risk/system-trends", async (req, res, next) => {
    try {
      await initGraph();
      res.json(await getSystemRiskTrends(req.query.from || "", req.query.to || ""));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/v2/risk/emerging", async (req, res, next) => {
    try {
      await initGraph();
      res.json(await getEmergingRisks(Number(req.query.limit || 5)));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/v2/risk/entity-trends/:entityId", async (req, res, next) => {
    try {
      await initGraph();
      res.json(await getEntityRiskTrends(req.params.entityId, req.query.from || "", req.query.to || ""));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/v2/related/:entityId", async (req, res, next) => {
    try {
      await initGraph();
      res.json(await getEntityRelated(req.params.entityId));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/v2/news/:eventId", async (req, res, next) => {
    try {
      await initGraph();
      const detail = await getNewsEventDetail(req.params.eventId);
      if (!detail) return res.status(404).json({ error: "News event not found" });
      res.json(detail);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/v2/news/reset", async (_req, res, next) => {
    try {
      await initGraph();
      await deleteAllNewsData();
      res.json({ ok: true, message: "All news data deleted from graph." });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/v2/reset/full", async (_req, res, next) => {
    try {
      const crawlStatus = getCrawlJobStatus();
      const osintStatus = getOsintJobStatus();
      if (crawlStatus.status === "running" || osintStatus.status === "running") {
        res.status(409).json({ error: "Stop active crawl or OSINT jobs before running a full reset." });
        return;
      }

      const result = await fullResetAllData();
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/v2/macro/overview", async (req, res, next) => {
    try {
      const forceRefresh = String(req.query.refresh || "").trim() === "1";
      const payload = await getMacroStressOverview({ forceRefresh });
      res.json(payload);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/v2/macro/refresh", async (_req, res, next) => {
    try {
      const payload = await getMacroStressOverview({ forceRefresh: true });
      res.json(payload);
    } catch (error) {
      next(error);
    }
  });

  // V2 SPA catch-all
  app.get("/v2*", (_req, res) => {
    res.sendFile(path.join(publicDir, "v2", "index.html"));
  });

  app.get("*", (_req, res) => {
    res.sendFile(path.join(publicDir, "index.html"));
  });

  app.use((error, _req, res, _next) => {
    console.error(error);
    res.status(500).json({ error: error.message || "Internal server error" });
  });

  return app;
}

let server = null;

export async function startServer(port = Number(process.env.PORT || 3000)) {
  const app = createApp();
  await initGraph();
  server = app.listen(port, () => {
    console.log(`[web] AllSight UI running at http://localhost:${port}`);
  });
  return server;
}

const MODULE_PATH = fileURLToPath(import.meta.url);

function isDirectExecution() {
  return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === MODULE_PATH;
}

async function shutdown() {
  if (!server) {
    await closeGraph();
    process.exit(0);
    return;
  }
  server.close(async () => {
    await closeGraph();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

if (isDirectExecution()) {
  startServer().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
