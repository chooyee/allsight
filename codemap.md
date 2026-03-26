# AllSight Codemap

## 1. Short architecture summary

AllSight is a Node.js ES module system for supervisory risk intelligence. It combines:

- A web/API control plane (`src/web`) for dashboard, chat, ingest, and crawl orchestration
- A graph backbone in Kuzu (`src/graph`) for exposure and relationship queries
- A vector/news memory in LanceDB (`src/ingestion/newsIngestion.js`)
- A markdown vault (`vault/**`, accessed by `src/vault`) as durable analyst-readable memory
- A storage facade (`src/storage`) that is graph-first for risk state, with optional vault projection via env flag
- A projection layer (`src/projection`) that materializes vault views from graph + LanceDB pointers
- LLM-assisted ingestion, investigation, and autonomous crawling (`src/ingestion`, `src/rag`, `src/web/llmService.js`)

Core runtime loop:
bootstrap/sync data -> ingest article -> write graph metadata + memory pointer + LanceDB document -> retrieve context -> score risk -> storage facade -> graph risk state (+ optional vault projection).
projection job -> read graph + LanceDB pointer keys -> render vault view markdown under `vault/views/**`.

## 2. Entry points and runtime boundaries

Primary entry points:

- `npm start` -> `src/web/server.js` (Express app + UI API)
- `npm run demo` -> `src/main.js` (scripted end-to-end flow)
- `npm run bootstrap` -> `src/bootstrap/bootstrapBank.js` (bank initialization utility)
- `npm run crawl` -> `.claude/skills/news-crawler/run.js` (skill-local crawler entry)

UI entry points:

- V1 dashboard: `http://localhost:3000/` -> `public/index.html` (vertical scroll layout)
- V2 causation canvas: `http://localhost:3000/v2/` -> `public/v2/index.html` (multi-view SPA with nav rail)

Runtime boundaries:

- Web/API boundary: `src/web/server.js` + `public/**` (including `public/v2/**` for V2 UI)
- Graph persistence boundary: `src/graph/graphClient.js` / `src/graph/kuzu_schema.cypher`
- Vector persistence boundary: LanceDB table `news_events` in `src/ingestion/newsIngestion.js`
- Storage abstraction boundary: `src/storage/storageService.js` (facade) + `src/storage/vaultProjectionService.js` (current adapter)
- Projection boundary: `src/projection/vaultProjector.js` (generator) and `src/projection/runVaultProjection.js` (runner)
- Vault boundary: markdown frontmatter read/write in `src/vault/vaultReader.js` / `src/vault/vaultWriter.js`
- LLM boundary: OpenAI calls in `src/ingestion/articleAnalyzer.js`, `src/rag/graphRag.js`, `src/web/llmService.js`, `src/ingestion/crawlAgent.js`, `src/ingestion/osintAgent.js`

## 3. Major modules and responsibilities

### `src/web`

- `server.js`: REST API surface and lifecycle (health, dashboard, graph queries, chat, crawl/osint jobs, sync, bootstrap, news ingest, investigations, V2 causation/heatmap/related endpoints, V2 SPA catch-all)
- `dashboardData.js`: aggregates graph + projection-layer bank metrics for UI summary; `getHeatmapSummary()` for V2 risk heatmap with normalized heat values
- `crawlJobs.js`: in-memory async job state machine for risk crawl and OSINT crawl
- `llmService.js`: chat-with-tools orchestration (`query_kuzu`, `search_lancedb_news`) plus deterministic fallback
- `swagger.js`: OpenAPI/Swagger docs wiring

### `src/graph`

- `graphClient.js`: initializes Kuzu, applies schema, runs prepared queries
- `kuzu_schema.cypher`: canonical node/edge schema including `BorrowerSignal`, `SupervisoryAlert`, and `NewsMemoryPointer`
- `graphQueries.js`: read/query API plus write helpers for institutions, borrowers, sectors, overlaps, snapshots, borrower signals, and supervisory alerts. V2 additions: `getCausationChain(entityId)` for multi-hop event→impact→signal→alert traversal, `getRiskHeatmap()` for banks×sectors exposure matrix, `getEntityRelated(entityId)` for typed 1-hop neighbors with relationship metadata
- `osintGraphWriter.js`: writes OSINT entities/relations (personnel, partners, subsidiaries, events) into graph

### `src/bootstrap`

- `bootstrapBank.js`: idempotent graph upserts from Pillar 3-like input; projects state via `storageService`
- `syncVault.js`: reverse sync from vault markdown back into graph

### `src/ingestion`

- `newsIngestion.js`: main article ingestion pipeline (embed -> LanceDB write -> entity extraction -> graph writes -> impact nodes)
  - creates explicit `NewsMemoryPointer` linked to each `NewsEvent` (graph pointer -> LanceDB record key)
- `articleAnalyzer.js` + `entityExtractor.js`: LLM structured analysis and borrower/entity matching
- `impactAnalyzer.js`: deterministic/semi-deterministic impact record construction
- `crawlAgent.js`: autonomous risk crawler loop, skill-prompted decisions, Tavily pre-discovery, article extraction + risk pipeline
- `osintAgent.js`: autonomous OSINT crawler loop, structured OSINT extraction, graph persistence
- `scraper.js` + `scraperConfig.js`: Playwright/Firecrawl scraping and source handling
- `tavilyClient.js` + `firecrawlClient.js`: external search/scrape adapters

### `src/rag`

- `graphRag.js`: retrieval composition across graph + vault + similar-news, brief synthesis, and end-to-end graph-RAG alert flow

### `src/risk`

- `riskEngine.js`: exposure/sector/sentiment score computation and alert thresholding; writes through `storageService` projection calls

### `src/storage`

- `storageService.js`: phase-3 facade; writes borrower signals and supervisory alerts to graph first, optional vault projection (`ENABLE_VAULT_RISK_PROJECTION`)
- `vaultProjectionService.js`: adapter delegating projection reads/writes to existing vault modules

### `src/projection`

- `vaultProjector.js`: phase-4 projection generator for:
  - `vault/views/banks/<bank>/alerts.md`
  - `vault/views/borrowers/<borrower>/timeline.md`
  - `vault/views/system/cross-bank-overlap.md`
  - `vault/views/system/news-memory-pointers.md`
- `runVaultProjection.js`: CLI runner (`npm run project:vault`)

### `src/vault`

- `vaultWriter.js`: creates and mutates markdown dossiers/summaries/alerts
- `vaultReader.js`: list/read/find APIs across bank vault hierarchy

### `src/agents`

- `folderFramework.js`: instruction bundle loader (root identity + CONTEXT + skill docs), used by crawler agents

### `src/utils`

- `config.js`: paths, model settings, risk defaults, slug utility
- `frontmatter.js`: YAML frontmatter parse/serialize
- `crawlLogger.js`: structured crawl logging to `log/`

### UI (V1)

- `public/index.html`: single-page supervisory cockpit (vertical scroll layout)
- `public/assets/app.js`: UI state management, API calls, Cytoscape graph rendering, chat evidence rendering
- `public/assets/styles.css`: custom style layer

### UI (V2) — Causation Canvas

Multi-view SPA at `/v2/` with nav rail layout, hash-based routing, and a slide-out detail drawer. Designed to make the Entity → Event → Risk → Action → Impact → Consequence chain a first-class visual element.

- `public/v2/index.html`: shell with nav rail + view container + detail drawer
- `public/v2/app.js`: hash router (`#/entities`, `#/timeline`, `#/risk`, `#/graph`, `#/ops`), global state, event bus for cross-view navigation, shared API/formatting helpers
- `public/v2/styles.css`: V2 design tokens, nav rail, drawer, causation lane, heatmap cell, skeleton loading styles
- `public/v2/components/nav.js`: 5-item nav rail with inline SVG icons, active state indicator, "Back to V1" link
- `public/v2/components/drawer.js`: slide-from-right detail panel (420px), keyboard dismiss, `openDrawer()`/`closeDrawer()` exports
- `public/v2/components/heatmap.js`: banks × sectors HTML table heatmap with cyan→acid→flare color interpolation, click-to-drawer detail
- `public/v2/components/timeline-card.js`: reusable causation card component for swim-lane rendering (event/impact/signal/alert variants)
- `public/v2/views/entities.js`: entity tree (banks, news, impacts) with search filter + Cytoscape mini-graph for selected entity + detail panel
- `public/v2/views/timeline.js`: 4-lane horizontal causation swim lanes (NewsEvent → ImpactAssessment → BorrowerSignal → SupervisoryAlert), entity selector, chain summary metrics, causation link list
- `public/v2/views/risk.js`: risk heatmap + alert severity bar chart + top borrowers by signal count + system metrics strip
- `public/v2/views/graph.js`: enhanced Cytoscape with node-type filter checkboxes, layout presets (cose/concentric/breadthfirst/circle/grid), node search with highlight/dim, legend, inspector panel
- `public/v2/views/ops.js`: tabbed interface (Risk Crawl / OSINT / Article Ingest / Analyst Chat) porting V1 operational forms

## 4. Important flows and relationships

### Flow A: Manual news ingest -> alert

1. UI posts `/api/news/ingest` (`public/assets/app.js` -> `src/web/server.js`)
2. `runGraphRagAlertFlow(article)` (`src/rag/graphRag.js`)
3. `ingestNews(article)` (`src/ingestion/newsIngestion.js`)
4. Writes:
   - LanceDB `news_events`
   - Kuzu `NewsEvent`, `NewsMemoryPointer`, `MENTIONED_IN_NEWS`, `IMPACTS_SECTOR`, `ImpactAssessment`, impact edges
5. Retrieval context (`graphRag`) from graph + vault + similar news
6. `evaluateRisk(...)` (`src/risk/riskEngine.js`)
7. `storageService` graph-first writes:
   - `BorrowerSignal` (identity/action/consequence/impact summary)
   - `SupervisoryAlert` (identity/action/consequence/impact + score)
   - graph relationships: borrower->signal, signal->news, institution->alert, alert->borrower, alert->news
8. Optional vault projection updates remain for backward compatibility

### Flow B: Autonomous risk crawl

1. `POST /api/crawl/start` -> `startCrawlJob` (`src/web/crawlJobs.js`)
2. Background `runCrawlSession` (`src/ingestion/crawlAgent.js`)
3. Loads instruction bundle via folder framework + skill prompt template
4. Discovers/extracts articles (Tavily/Playwright/Firecrawl)
5. For each article: graph-RAG ingest flow + risk evaluation
6. Job status exposed by `/api/crawl/status` and rendered in UI

### Flow C: OSINT crawl

1. `POST /api/osint/start` -> `startOsintJob`
2. `runOsintSession` uses OSINT skill prompt and crawling loop
3. Extracted article -> LLM structured OSINT intel
4. `storeOsintIntel` writes personnel/partner/subsidiary/event nodes and edges in graph
5. Results available via `/api/osint/status` and dashboard graph snapshot

### Flow D: Analyst chat with evidence

1. UI sends `/api/chat/graph`
2. `chatWithGraph` iteratively executes tool calls:
   - `query_kuzu` -> `runReadOnlyGraphQuery`
   - `search_lancedb_news` -> `searchSimilarNews`
3. Returns answer + structured evidence blocks to UI

### Flow E: Projection rebuild (Phase 4)

1. Trigger via CLI `npm run project:vault` or API `POST /api/projection/rebuild`
2. `rebuildVaultViews()` reads graph state (`alerts`, `signals`, `overlaps`, `news pointers`)
3. Resolves LanceDB article excerpts using pointer keys when available
4. Writes vault views with explicit Identity / Relationship / Action / Consequence-Impact sections

## 5. Mermaid diagram

```mermaid
flowchart LR
  UI_V1[public/index.html + app.js] --> API[src/web/server.js]
  UI_V2[public/v2/ SPA] --> API

  API --> Dash[src/web/dashboardData.js]
  API --> Chat[src/web/llmService.js]
  API --> Jobs[src/web/crawlJobs.js]
  API --> RAG[src/rag/graphRag.js]
  API --> Risk[src/risk/riskEngine.js]
  API --> Boot[src/bootstrap/bootstrapBank.js]
  API --> Sync[src/bootstrap/syncVault.js]
  API --> Storage[src/storage/storageService.js]
  API --> Projector[src/projection/vaultProjector.js]
  API --> GQ[src/graph/graphQueries.js]

  Boot --> GC[src/graph/graphClient.js]
  Sync --> GC
  GQ --> GC

  RAG --> Ingest[src/ingestion/newsIngestion.js]
  RAG --> ER[src/ingestion/entityExtractor.js]
  RAG --> GQ
  RAG --> VaultR[src/vault/vaultReader.js]

  Ingest --> Embed[src/ingestion/embeddingClient.js]
  Ingest --> Impact[src/ingestion/impactAnalyzer.js]
  Ingest --> GC
  Ingest --> Lance[(LanceDB .data/lance)]
  Ingest --> Pointer[NewsMemoryPointer]

  Boot --> Storage
  Dash --> Storage
  Risk --> GQ
  Risk --> Storage
  Storage --> GQ
  Storage --> VaultR[src/vault/vaultReader.js]
  Storage --> VaultW[src/vault/vaultWriter.js]
  Projector --> GQ
  Projector --> Lance
  Projector --> Vault

  Jobs --> Crawl[src/ingestion/crawlAgent.js]
  Jobs --> Osint[src/ingestion/osintAgent.js]
  Crawl --> Scrape[src/ingestion/scraper.js]
  Crawl --> Tavily[src/ingestion/tavilyClient.js]
  Crawl --> RAG
  Crawl --> Risk
  Osint --> Scrape
  Osint --> OGW[src/graph/osintGraphWriter.js]
  OGW --> GC

  GC --> Kuzu[(Kuzu .data/kuzu)]
  GQ --> Kuzu
  VaultR --> Vault[(vault markdown)]
  VaultW --> Vault
```

### Projection record model (explicit I/R/A/C)

- Identity: `bank_name`, `borrower_name`, `event_id`, `signal_id` or `alert_id`
- Relationship: borrower->signal->news and institution->alert->borrower/news
- Action: `news_signal_appended` or `alert_created`
- Consequence/Impact: `borrower_timeline_updated` or `supervisor_review_required` plus `impact_summary`, `risk_score`
- Operational toggle: set `ENABLE_VAULT_RISK_PROJECTION=true` to mirror risk updates back to vault markdown

## 6. Hotspots, seams, and likely edit locations

Hotspots:

- `src/web/server.js`: central orchestration and API contract surface
- `src/ingestion/crawlAgent.js`: longest, most coupled runtime loop
- `src/ingestion/newsIngestion.js`: central cross-store write path (graph + vector)
- `src/graph/graphQueries.js`: shared query dependency across web, risk, and RAG
- `src/storage/storageService.js`: migration seam controlling projection writes/reads
- `src/projection/vaultProjector.js`: projection materialization logic and view contracts
- `src/vault/vaultWriter.js`: alert/dossier persistence path

Extension seams:

- New graph analytics: add query functions in `src/graph/graphQueries.js`, then surface in API/UI
- New ingest intelligence: extend `impactAnalyzer.js` and `graphRag.js` synthesis contract
- New crawl strategies: plug into `crawlAgent.js` action handling or discovery stage
- New chat tools: extend `TOOL_DEFINITIONS` and `executeToolCall` in `src/web/llmService.js`

Likely edit locations by intent:

- V2 UI view/component change: `public/v2/views/*.js`, `public/v2/components/*.js`, `public/v2/app.js`
- V2 causation chain query change: `src/graph/graphQueries.js` (`getCausationChain`), `public/v2/views/timeline.js`
- V2 heatmap data change: `src/graph/graphQueries.js` (`getRiskHeatmap`), `src/web/dashboardData.js` (`getHeatmapSummary`)
- V1 dashboard metric bug/UI issue: `src/web/dashboardData.js`, `public/assets/app.js`
- Projection view format change: `src/projection/vaultProjector.js`, `src/utils/frontmatter.js`
- Alerting threshold/logic change: `src/risk/riskEngine.js`, `src/utils/config.js`, `src/storage/storageService.js`
- Graph schema/entity change: `src/graph/kuzu_schema.cypher`, `src/graph/graphClient.js`, `src/graph/graphQueries.js`
- Vault format change: `src/vault/vaultWriter.js`, `src/utils/frontmatter.js`

Suggested onboarding reading order:

1. `AGENTS.md`
2. `src/utils/config.js`
3. `src/web/server.js`
4. `src/graph/graphClient.js` + `src/graph/graphQueries.js`
5. `src/ingestion/newsIngestion.js`
6. `src/rag/graphRag.js`
7. `src/storage/storageService.js` + `src/storage/vaultProjectionService.js`
8. `src/risk/riskEngine.js`
9. `src/vault/vaultReader.js` + `src/vault/vaultWriter.js`
10. `public/assets/app.js` (V1 UI)
11. `public/v2/app.js` + `public/v2/views/timeline.js` (V2 UI — causation canvas)
12. `src/ingestion/crawlAgent.js` and `src/ingestion/osintAgent.js`

### Flow F: V2 Causation Timeline

1. V2 UI selects an entity (borrower or institution) and calls `GET /api/v2/causation/:entityId`
2. `getCausationChain(entityId)` runs 4-8 parallel Cypher queries to traverse: entity → MENTIONED_IN_NEWS → NewsEvent → HAS_IMPACT → ImpactAssessment, entity → HAS_SIGNAL → BorrowerSignal, institution → HAS_ALERT → SupervisoryAlert
3. Returns assembled chain: `{ entity, events[], impacts[], signals[], alerts[], chain[] }`
4. V2 timeline view renders 4 horizontal swim lanes with cards positioned per lane
5. Cross-view navigation: clicking entities/cards navigates between V2 views via event bus

### V2 API endpoints

- `GET /api/v2/causation/:entityId`: multi-hop causation chain (events → impacts → signals → alerts)
- `GET /api/v2/heatmap`: banks × sectors matrix with exposure, risk weight, borrower count, signal count, normalized heat
- `GET /api/v2/related/:entityId`: typed 1-hop neighbors with relationship metadata (exposure, facility, signals)

## 7. Open questions / known unknowns

- `src/main.js` references `sampleArticle` without a local declaration in current file content; demo path may be stale.
- Crawler skill prompts are loaded from `.claude/skills/*`; exact prompt behavior depends on those external markdown templates.
- No persistence queue/transaction layer exists between graph and vault writes; partial-write recovery is not explicit.
