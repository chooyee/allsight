import { createRequire } from "module";

const require = createRequire(import.meta.url);
const swaggerUi = require("swagger-ui-express");

export const swaggerSpec = {
  openapi: "3.0.3",
  info: {
    title: "AllSight API",
    version: "1.0.0",
    description: "Multi-Bank Supervisory Intelligence Platform — systemic risk monitoring API.",
  },
  servers: [{ url: "/api", description: "Local server" }],
  tags: [
    { name: "System", description: "Health and diagnostics" },
    { name: "Bootstrap", description: "Seed a bank into the graph" },
    { name: "Sync", description: "Sync vault data to the graph" },
    { name: "Dashboard", description: "Summary views and graph data" },
    { name: "Graph", description: "Raw Kuzu graph queries" },
    { name: "Crawl", description: "News crawl jobs" },
    { name: "News", description: "News ingestion and risk alerting" },
    { name: "Investigations", description: "Article and borrower investigation" },
    { name: "Chat", description: "LLM chat over graph context" },
  ],
  paths: {
    "/health": {
      get: {
        tags: ["System"],
        summary: "Health check",
        responses: {
          200: {
            description: "Service is healthy",
            content: {
              "application/json": {
                example: { ok: true, crawl: { running: false, steps: 0 } },
              },
            },
          },
        },
      },
    },

    "/sync/vault-to-graph": {
      post: {
        tags: ["Sync"],
        summary: "Sync vault markdown files into the Kuzu graph",
        description: "Reads all banks, sectors, and borrowers from the vault and upserts them as graph nodes and edges. Use this when the graph is empty or out-of-sync with vault data.",
        responses: {
          200: {
            description: "Sync completed",
            content: {
              "application/json": {
                example: { ok: true, banks: 1, sectors: 6, borrowers: 4 },
              },
            },
          },
        },
      },
    },

    "/bootstrap": {
      post: {
        tags: ["Bootstrap"],
        summary: "Bootstrap a bank with sectors and borrowers",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["bank_name", "sectors", "borrowers"],
                properties: {
                  bank_name: { type: "string", example: "Maybank" },
                  sectors: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["name", "exposure"],
                      properties: {
                        name: { type: "string", example: "Real Estate" },
                        exposure: { type: "number", example: 5000000 },
                        risk_weight: { type: "number", example: 1.5, default: 1 },
                        pillar3_reference: { type: "string", example: "Table 22a" },
                      },
                    },
                  },
                  borrowers: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["name", "sector", "exposure"],
                      properties: {
                        name: { type: "string", example: "Acme Property Sdn Bhd" },
                        sector: { type: "string", example: "Real Estate" },
                        exposure: { type: "number", example: 1200000 },
                        facility_type: { type: "string", example: "term loan" },
                        pillar3_reference: { type: "string", example: "Table 23b" },
                        risk_rating: { type: "string", example: "BB" },
                        country: { type: "string", example: "MY" },
                      },
                    },
                  },
                },
              },
              example: {
                bank_name: "Maybank",
                sectors: [
                  { name: "Real Estate", exposure: 5000000, risk_weight: 1.5, pillar3_reference: "Table 22a" },
                  { name: "Construction", exposure: 3000000, risk_weight: 1.2 },
                ],
                borrowers: [
                  {
                    name: "Acme Property Sdn Bhd",
                    sector: "Real Estate",
                    exposure: 1200000,
                    facility_type: "term loan",
                    risk_rating: "BB",
                    country: "MY",
                  },
                  {
                    name: "BuildCo Sdn Bhd",
                    sector: "Construction",
                    exposure: 800000,
                    facility_type: "revolving credit",
                    risk_rating: "B+",
                    country: "MY",
                  },
                ],
              },
            },
          },
        },
        responses: {
          201: {
            description: "Bank bootstrapped successfully",
            content: {
              "application/json": {
                example: { ok: true, bank: "Maybank" },
              },
            },
          },
          400: {
            description: "Validation error",
            content: {
              "application/json": {
                example: { error: "bank_name is required" },
              },
            },
          },
        },
      },
    },

    "/dashboard/summary": {
      get: {
        tags: ["Dashboard"],
        summary: "Get high-level dashboard summary across all banks",
        responses: {
          200: {
            description: "Dashboard summary",
            content: {
              "application/json": {
                example: {
                  banks: [{ name: "Maybank", totalExposure: 8000000, borrowerCount: 2 }],
                  totalBanks: 1,
                  totalBorrowers: 2,
                },
              },
            },
          },
        },
      },
    },

    "/dashboard/graph": {
      get: {
        tags: ["Dashboard"],
        summary: "Get a full graph snapshot (nodes + edges)",
        responses: {
          200: {
            description: "Graph snapshot",
            content: {
              "application/json": {
                example: {
                  nodes: [
                    { id: "bank-maybank", label: "Maybank", type: "Bank" },
                    { id: "sector-real-estate", label: "Real Estate", type: "Sector" },
                  ],
                  edges: [
                    { from: "bank-maybank", to: "sector-real-estate", label: "EXPOSED_TO" },
                  ],
                },
              },
            },
          },
        },
      },
    },

    "/dashboard/banks/{bankName}": {
      get: {
        tags: ["Dashboard"],
        summary: "Get detail for a specific bank",
        parameters: [
          {
            name: "bankName",
            in: "path",
            required: true,
            schema: { type: "string" },
            example: "Maybank",
          },
        ],
        responses: {
          200: {
            description: "Bank detail",
            content: {
              "application/json": {
                example: {
                  name: "Maybank",
                  sectors: [{ name: "Real Estate", exposure: 5000000, risk_weight: 1.5 }],
                  borrowers: [{ name: "Acme Property Sdn Bhd", exposure: 1200000, risk_rating: "BB" }],
                },
              },
            },
          },
        },
      },
    },

    "/dashboard/nodes/{nodeId}": {
      get: {
        tags: ["Dashboard"],
        summary: "Get a node and its immediate neighbors",
        parameters: [
          {
            name: "nodeId",
            in: "path",
            required: true,
            schema: { type: "string" },
            example: "bank-maybank",
          },
        ],
        responses: {
          200: {
            description: "Node neighborhood",
            content: {
              "application/json": {
                example: {
                  node: { id: "bank-maybank", label: "Maybank", type: "Bank" },
                  neighbors: [{ id: "sector-real-estate", label: "Real Estate", relation: "EXPOSED_TO" }],
                },
              },
            },
          },
        },
      },
    },

    "/kuzu/query": {
      post: {
        tags: ["Graph"],
        summary: "Run a read-only Kuzu Cypher query",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  query: { type: "string" },
                },
              },
              example: { query: "MATCH (b:Bank)-[:EXPOSED_TO]->(s:Sector) RETURN b.name, s.name LIMIT 10" },
            },
          },
        },
        responses: {
          200: {
            description: "Query results",
            content: {
              "application/json": {
                example: {
                  rows: [
                    { "b.name": "Maybank", "s.name": "Real Estate" },
                  ],
                },
              },
            },
          },
        },
      },
    },

    "/crawl/status": {
      get: {
        tags: ["Crawl"],
        summary: "Get current crawl job status",
        responses: {
          200: {
            description: "Crawl status",
            content: {
              "application/json": {
                example: { running: false, steps: 0, startUrls: [], articlesFound: 3 },
              },
            },
          },
        },
      },
    },

    "/crawl/start": {
      post: {
        tags: ["Crawl"],
        summary: "Start a news crawl job",
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  startUrls: { type: "array", items: { type: "string" } },
                  maxSteps: { type: "integer", default: 12 },
                  delayMs: { type: "integer", default: 800 },
                },
              },
              example: {
                startUrls: ["https://theedgemarkets.com"],
                maxSteps: 15,
                delayMs: 1000,
              },
            },
          },
        },
        responses: {
          202: {
            description: "Crawl job started",
            content: {
              "application/json": {
                example: { ok: true, jobId: "crawl-1710000000000" },
              },
            },
          },
          409: {
            description: "A crawl is already running",
            content: {
              "application/json": {
                example: { error: "crawl already running" },
              },
            },
          },
        },
      },
    },

    "/news/ingest": {
      post: {
        tags: ["News"],
        summary: "Ingest a news article, run graph-RAG investigation and risk alerts",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["title", "body", "source", "date", "url"],
                properties: {
                  title: { type: "string" },
                  body: { type: "string" },
                  source: { type: "string" },
                  date: { type: "string", format: "date" },
                  url: { type: "string", format: "uri" },
                  sentiment_score: { type: "number", minimum: -1, maximum: 1 },
                },
              },
              example: {
                title: "Acme Property faces cash-flow squeeze amid rising rates",
                body: "Acme Property Sdn Bhd reported a 40% decline in operating cash flow for Q1 2026, citing higher borrowing costs...",
                source: "The Edge Markets",
                date: "2026-03-14",
                url: "https://theedgemarkets.com/article/acme-cashflow-2026",
                sentiment_score: -0.72,
              },
            },
          },
        },
        responses: {
          201: {
            description: "Article ingested with investigation results and risk alerts",
            content: {
              "application/json": {
                example: {
                  ok: true,
                  ingestionResult: { articleId: "art-abc123", borrowersLinked: ["Acme Property Sdn Bhd"] },
                  investigation: { summary: "Borrower shows signs of liquidity stress.", relatedNodes: [] },
                  alerts: [{ level: "HIGH", message: "Acme Property: cash-flow deterioration detected." }],
                },
              },
            },
          },
          400: {
            description: "Missing required fields",
            content: {
              "application/json": {
                example: { error: "title, body, source, date, and url are required" },
              },
            },
          },
        },
      },
    },

    "/investigations/article": {
      post: {
        tags: ["Investigations"],
        summary: "Investigate a news article against the graph (no ingestion)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["title", "body"],
                properties: {
                  title: { type: "string" },
                  body: { type: "string" },
                  source: { type: "string", default: "manual-review" },
                  date: { type: "string", format: "date" },
                  url: { type: "string", format: "uri", default: "about:blank" },
                },
              },
              example: {
                title: "Construction sector NPL ratio rises to 8%",
                body: "Bank Negara data shows non-performing loans in the construction sector reached 8% in February 2026...",
                source: "manual-review",
                date: "2026-03-14",
              },
            },
          },
        },
        responses: {
          200: {
            description: "Investigation result",
            content: {
              "application/json": {
                example: {
                  summary: "Construction sector NPL stress. Exposed banks: Maybank (RM 3M).",
                  affectedBorrowers: ["BuildCo Sdn Bhd"],
                  relatedNodes: [],
                },
              },
            },
          },
        },
      },
    },

    "/investigations/borrowers/{borrowerName}": {
      get: {
        tags: ["Investigations"],
        summary: "Run a deep investigation on a specific borrower",
        parameters: [
          {
            name: "borrowerName",
            in: "path",
            required: true,
            schema: { type: "string" },
            example: "Acme Property Sdn Bhd",
          },
        ],
        responses: {
          200: {
            description: "Borrower investigation result",
            content: {
              "application/json": {
                example: {
                  borrower: "Acme Property Sdn Bhd",
                  riskRating: "BB",
                  exposure: 1200000,
                  recentAlerts: [{ level: "HIGH", message: "Cash-flow deterioration." }],
                  relatedArticles: ["https://theedgemarkets.com/article/acme-cashflow-2026"],
                },
              },
            },
          },
        },
      },
    },

    "/chat/graph": {
      post: {
        tags: ["Chat"],
        summary: "Chat with the LLM using graph context",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["message"],
                properties: {
                  message: { type: "string" },
                  history: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        role: { type: "string", enum: ["user", "assistant"] },
                        content: { type: "string" },
                      },
                    },
                  },
                },
              },
              example: {
                message: "Which borrowers have the highest exposure in the Real Estate sector?",
                history: [],
              },
            },
          },
        },
        responses: {
          200: {
            description: "LLM response with graph context",
            content: {
              "application/json": {
                example: {
                  reply: "In the Real Estate sector, Acme Property Sdn Bhd has the highest exposure at RM 1.2M under Maybank.",
                },
              },
            },
          },
          400: {
            description: "Missing message",
            content: {
              "application/json": {
                example: { error: "message is required" },
              },
            },
          },
        },
      },
    },
  },
};

export { swaggerUi };
