
# 🔧 AI CODING AGENT PROMPT

You are a **Senior Fullstack Engineer and Graph Data Architect**.

Your task is to **refactor an existing news-ingestion and visualization system** into a **graph-driven financial intelligence platform**.

---

# 1. OBJECTIVE

Redesign the data model and UI to follow this structure:

```
Article
  → Entities
  → Events (multi)
  → Risk Signals (derived)
```

The system must support:

* Exploration by:

  * Entity (e.g. banks like Maybank)
  * Time (Year → Month)
  * Risk Type (e.g. capital pressure, credit risk)

* Graph visualization of relationships:
  Example:

  ```
  Maybank → 2026 → Mar → capital_pressure → Article Sources
  ```

* Foundation for:

  * Trend detection
  * Supervisory risk monitoring
  * Multi-article aggregation

---

# 2. DATA MODEL (MANDATORY)

Refactor backend schema into **4 core node types**:

## A. Article

```json
{
  "id": "string",
  "title": "string",
  "source": "string",
  "published_at": "YYYY-MM-DD",
  "url": "string",
  "sentiment": "number"
}
```

---

## B. Entity

```json
{
  "id": "org-<slug>",
  "type": "organization",
  "name": "string",
  "role": "bank | regulator | company"
}
```

---

## C. Event (Atomic Facts)

```json
{
  "id": "evt-<type>-<n>",
  "type": "capital_status | asset_quality | credit_growth",
  "actor": "entity_id",
  "metrics": {
    "key": "number"
  },
  "time": "YYYY-MM",
  "article_id": "string"
}
```

---

## D. Risk Signal (Derived Layer)

```json
{
  "id": "risk-<type>-<n>",
  "type": "capital_pressure | credit_risk | systemic_risk",
  "severity": "low | medium | high",
  "direction": "positive | negative",
  "entity_id": "string",
  "event_id": "string",
  "time": "YYYY-MM"
}
```

---

# 3. GRAPH RELATIONSHIPS (CRITICAL)

Implement relationships as edges:

```
(Entity) -[:INVOLVED_IN]-> (Event)
(Event) -[:DERIVED_RISK]-> (RiskSignal)
(Event) -[:FROM_ARTICLE]-> (Article)

(RiskSignal) -[:BELONGS_TO]-> (Entity)
(RiskSignal) -[:OCCURRED_IN]-> (TimeNode)
```

---

## Time Hierarchy Nodes (IMPORTANT)

Create explicit time nodes:

```
Year → Month
```

Example:

```
(2026) → (2026-03)
```

Connect:

```
Event → Month
RiskSignal → Month
```

---

# 4. UI REQUIREMENTS

Ensure **Graph Exploration UI** feature with:

## A. Entry Points

User can start from:
* sector
* Entity (e.g. Maybank)
* Risk Type (e.g. capital pressure)
* Time (year/month)

---

## B. Graph Visualization

Display nodes and edges:

Example path:

```
[sector]
   ↓
[Maybank]
   ↓
[2026]
   ↓
[March]
   ↓
[Capital Pressure Risk]
   ↓
[Articles]
```

---

## C. Filters (MANDATORY)

* Entity selector
* Date range (Year / Month)
* Risk type
* Severity

---

## D. Interactions

* Click entity → show all related events + risks
* Click risk → show contributing events + articles
* Click article → show extracted metrics

---

# 5. TREND ANALYSIS FOUNDATION

Prepare backend aggregation APIs:

## A. Risk Trend API

```
GET /risk/trends?entity=maybank&type=capital_pressure
```

Returns:

```json
[
  { "month": "2026-01", "count": 2 },
  { "month": "2026-02", "count": 5 }
]
```

---

## B. Metric Trend API

```
GET /metrics/trends?entity=maybank&metric=rwcr
```

---

# 6. INGESTION PIPELINE (IMPORTANT)

Refactor ingestion to:

```
Raw News
  → LLM Extraction (Article, Entities, Events)
  → Risk Derivation नियम (rules, not LLM)
  → Store in Graph DB
```

---


---

# 7. DESIGN PRINCIPLES

* Events must be **atomic and metric-driven**
* Risk must be **derived, not copied from text**
* Avoid redundant layers (no “impact”, “consequence”)
* Optimize for:

  * graph traversal
  * trend queries
  * explainability

---

# 8. SUCCESS CRITERIA

The system must allow:

1. Query:
   → “Show all capital pressure signals for [entity | sector] in 2026”

2. Visual:
   → Graph showing entity → time → risk → articles

3. Insight:
   → Detect increasing trend in risk signals over time

---

# OPTIONAL (HIGH VALUE)

If possible, implement:

* Risk scoring aggregation per entity
* Alert when risk trend increases MoM

---

If you want, I can next:

* Generate **Neo4j Cypher schema + sample inserts**
* Or design the **exact UI wireframe (screens + interactions)** so your dev agent builds faster and cleaner
