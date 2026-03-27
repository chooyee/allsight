import { createRequire } from "module";

const require = createRequire(import.meta.url);
const swaggerUi = require("swagger-ui-express");

export const swaggerSpec = {
  openapi: "3.0.3",
  info: {
    title: "AllSight API",
    version: "2.0.0",
    description: "Graph-driven supervisory intelligence API built around Article, Entity, Event, RiskSignal, and time hierarchy nodes.",
  },
  servers: [{ url: "/api", description: "Local server" }],
  tags: [
    { name: "System", description: "Health and diagnostics" },
    { name: "Bootstrap", description: "Seed graph exposure context" },
    { name: "Dashboard", description: "High-level summary and heatmap endpoints" },
    { name: "Entities", description: "Entity exploration and detail" },
    { name: "Aliases", description: "Canonical entity alias management" },
    { name: "Risk", description: "Risk signal and trend endpoints" },
    { name: "Graph", description: "Graph snapshot and focused exploration" },
    { name: "News", description: "Article ingestion and article detail" },
    { name: "Macro", description: "Macro Stress Monitor and RSI endpoints" },
  ],
  paths: {
    "/health": {
      get: {
        tags: ["System"],
        summary: "Health check",
        responses: {
          200: {
            description: "Service status",
            content: {
              "application/json": {
                example: { ok: true, crawl: { running: false, status: "idle" } },
              },
            },
          },
        },
      },
    },
    "/dashboard/summary": {
      get: {
        tags: ["Dashboard"],
        summary: "Dashboard summary",
        responses: {
          200: {
            description: "Entity/event/risk summary",
            content: {
              "application/json": {
                example: {
                  totals: { banks: 1, entities: 6, sectors: 2, events: 4, signals: 3, articles: 2, nodes: 15, edges: 18 },
                  banks: [{ id: "org-maybank", name: "Maybank", signalCount: 2, highRiskCount: 1 }],
                  riskDistribution: { high: 1, medium: 1, low: 1 },
                },
              },
            },
          },
        },
      },
    },
    "/entities": {
      get: {
        tags: ["Entities"],
        summary: "List entities",
        parameters: [
          { name: "role", in: "query", schema: { type: "string" }, example: "bank" },
          { name: "type", in: "query", schema: { type: "string" }, example: "organization" },
          { name: "sector", in: "query", schema: { type: "string" }, example: "Construction" },
        ],
        responses: {
          200: {
            description: "Entity list",
            content: {
              "application/json": {
                example: [{ id: "org-maybank", name: "Maybank", role: "bank", type: "organization", sector: "" }],
              },
            },
          },
        },
      },
    },
    "/entity-aliases": {
      get: {
        tags: ["Aliases"],
        summary: "List canonical entity aliases",
        responses: {
          200: {
            description: "Alias groups",
            content: {
              "application/json": {
                example: [
                  {
                    canonical: "Bank Negara Malaysia",
                    aliases: ["BNM", "Bank Negara", "Central Bank of Malaysia"],
                  },
                ],
              },
            },
          },
        },
      },
      post: {
        tags: ["Aliases"],
        summary: "Add an alias to a canonical entity",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              example: {
                canonical: "Bank Negara Malaysia",
                alias: "BNM",
              },
            },
          },
        },
        responses: {
          201: {
            description: "Alias saved",
            content: {
              "application/json": {
                example: {
                  ok: true,
                  group: {
                    canonical: "Bank Negara Malaysia",
                    aliases: ["BNM", "Bank Negara"],
                  },
                },
              },
            },
          },
        },
      },
    },
    "/entities/{entityId}": {
      get: {
        tags: ["Entities"],
        summary: "Entity detail",
        parameters: [
          { name: "entityId", in: "path", required: true, schema: { type: "string" }, example: "org-maybank" },
        ],
        responses: {
          200: {
            description: "Entity detail with events and risks",
            content: {
              "application/json": {
                example: {
                  entity: { id: "org-maybank", name: "Maybank", role: "bank" },
                  events: [{ id: "evt-1", type: "credit_growth", summary: "Maybank credit exposure increased" }],
                  risks: [{ id: "risk-1", type: "concentration_risk", severity: "medium" }],
                },
              },
            },
          },
          404: { description: "Entity not found" },
        },
      },
    },
    "/entities/{entityId}/signals": {
      get: {
        tags: ["Risk"],
        summary: "Signals for one entity",
        parameters: [
          { name: "entityId", in: "path", required: true, schema: { type: "string" } },
          { name: "type", in: "query", schema: { type: "string" }, example: "credit_risk" },
          { name: "severity", in: "query", schema: { type: "string" }, example: "high" },
        ],
        responses: {
          200: {
            description: "Risk signals",
            content: {
              "application/json": {
                example: [{ id: "risk-1", type: "credit_risk", severity: "high", direction: "negative" }],
              },
            },
          },
        },
      },
    },
    "/risk/trends": {
      get: {
        tags: ["Risk"],
        summary: "Monthly risk trend for an entity and signal type",
        parameters: [
          { name: "entity", in: "query", required: true, schema: { type: "string" }, example: "org-maybank" },
          { name: "type", in: "query", required: true, schema: { type: "string" }, example: "credit_risk" },
        ],
        responses: {
          200: {
            description: "Trend points",
            content: {
              "application/json": {
                example: [{ month: "2026-03", count: 2, avg_severity: 2.5 }],
              },
            },
          },
        },
      },
    },
    "/metrics/trends": {
      get: {
        tags: ["Risk"],
        summary: "Monthly event metric trend for an entity",
        parameters: [
          { name: "entity", in: "query", required: true, schema: { type: "string" }, example: "org-acme-holdings" },
          { name: "metric", in: "query", required: true, schema: { type: "string" }, example: "exposure_value" },
        ],
        responses: {
          200: {
            description: "Metric trend points",
            content: {
              "application/json": {
                example: [{ month: "2026-03", value: 250000000 }],
              },
            },
          },
        },
      },
    },
    "/graph/explore": {
      get: {
        tags: ["Graph"],
        summary: "Focused graph exploration",
        parameters: [
          { name: "entry", in: "query", required: true, schema: { type: "string" }, example: "entity" },
          { name: "id", in: "query", required: true, schema: { type: "string" }, example: "org-maybank" },
          { name: "depth", in: "query", schema: { type: "integer" }, example: 2 },
        ],
        responses: {
          200: {
            description: "Subgraph",
            content: {
              "application/json": {
                example: {
                  nodes: [{ id: "org-maybank", label: "Maybank", type: "Entity" }],
                  edges: [{ id: "INVOLVED_IN:org-maybank->evt-1", source: "org-maybank", target: "evt-1", type: "INVOLVED_IN" }],
                  seedIds: ["org-maybank"],
                },
              },
            },
          },
        },
      },
    },
    "/news/ingest": {
      post: {
        tags: ["News"],
        summary: "Ingest one article and derive risk signals",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              example: {
                title: "Acme Holdings faces refinancing pressure",
                body: "Acme Holdings is negotiating with lenders after liquidity tightened.",
                source: "Example Wire",
                date: "2026-03-12",
                url: "https://example.test/article",
              },
            },
          },
        },
        responses: {
          201: {
            description: "Ingestion result",
            content: {
              "application/json": {
                example: {
                  ok: true,
                  ingestionResult: { articleId: "article-1234", eventIds: ["evt-1"] },
                  alerts: [{ bank: "Maybank", type: "credit_risk", severity: "high", risk_score: 0.81 }],
                },
              },
            },
          },
        },
      },
    },
    "/v2/reset/full": {
      post: {
        tags: ["System"],
        summary: "Full reset of persisted local data",
        responses: {
          200: {
            description: "Full reset completed",
            content: {
              "application/json": {
                example: {
                  ok: true,
                  message: "Full reset completed. Graph, LanceDB, vault bank data, projections, and logs were cleared.",
                },
              },
            },
          },
          409: {
            description: "Reset blocked by a running background job",
            content: {
              "application/json": {
                example: { error: "Stop active crawl or OSINT jobs before running a full reset." },
              },
            },
          },
        },
      },
    },
    "/v2/macro/overview": {
      get: {
        tags: ["Macro"],
        summary: "Macro stress overview with Aggregate RSI and strait-level stress",
        parameters: [
          {
            name: "refresh",
            in: "query",
            schema: { type: "string", enum: ["0", "1"] },
            description: "Set refresh=1 to force live refetch bypassing TTL cache.",
          },
        ],
        responses: {
          200: {
            description: "Macro RSI payload",
            content: {
              "application/json": {
                example: {
                  generatedAt: "2026-03-27T03:20:00.000Z",
                  aggregateRSI: 64.2,
                  kpis: {
                    myrStabilityGauge: { status: "watch", value: 0.132 },
                    tradeResilienceIndex: 91.4,
                    aggregateRSI: 64.2,
                  },
                  straits: [{ id: "malacca_strait", name: "Strait of Malacca", stressScore: 68.4 }],
                  anomalies: [{ level: "high", message: "Alert: High correlation detected for Suez/Supply Chain sentiment vs MYR volatility." }],
                },
              },
            },
          },
        },
      },
    },
    "/v2/macro/refresh": {
      post: {
        tags: ["Macro"],
        summary: "Force refresh macro stress data from upstream providers",
        responses: {
          200: {
            description: "Updated macro RSI payload",
          },
        },
      },
    },
    "/v2/causation/{entityId}": {
      get: {
        tags: ["Entities"],
        summary: "Entity causation chain",
        parameters: [
          { name: "entityId", in: "path", required: true, schema: { type: "string" }, example: "org-maybank" },
        ],
        responses: {
          200: {
            description: "Linked events, signals, articles, and chain links",
            content: {
              "application/json": {
                example: {
                  entity: { id: "org-maybank", label: "Maybank", role: "bank" },
                  events: [{ id: "evt-1", summary: "Refinancing pressure intensified" }],
                  risks: [{ id: "risk-1", type: "credit_risk", severity: "high" }],
                  articles: [{ id: "article-1", title: "Acme Holdings faces refinancing pressure" }],
                  chain: [{ from: "Maybank", relationship: "INVOLVED_IN", to: "Refinancing pressure intensified" }],
                },
              },
            },
          },
        },
      },
    },
  },
};

export { swaggerUi };
