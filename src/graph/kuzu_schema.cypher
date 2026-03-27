// ══════════════════════════════════════════════════════════════
// AllSight Graph Schema — Retrofit v2
// 4 core node types + Time hierarchy + Sector
// ══════════════════════════════════════════════════════════════

// ── Core Node Tables ──

CREATE NODE TABLE IF NOT EXISTS Article(
  id STRING,
  title STRING,
  source STRING,
  published_at STRING,
  url STRING,
  sentiment DOUBLE,
  created_at STRING,
  PRIMARY KEY (id)
);

CREATE NODE TABLE IF NOT EXISTS Entity(
  id STRING,
  type STRING,
  name STRING,
  role STRING,
  sector STRING,
  country STRING,
  PRIMARY KEY (id)
);

CREATE NODE TABLE IF NOT EXISTS Event(
  id STRING,
  type STRING,
  actor STRING,
  metrics STRING,
  time STRING,
  summary STRING,
  article_id STRING,
  created_at STRING,
  PRIMARY KEY (id)
);

CREATE NODE TABLE IF NOT EXISTS RiskSignal(
  id STRING,
  type STRING,
  severity STRING,
  direction STRING,
  entity_id STRING,
  event_id STRING,
  time STRING,
  rationale STRING,
  created_at STRING,
  PRIMARY KEY (id)
);

// ── Time Hierarchy ──

CREATE NODE TABLE IF NOT EXISTS Year(
  id STRING,
  PRIMARY KEY (id)
);

CREATE NODE TABLE IF NOT EXISTS Month(
  id STRING,
  year_id STRING,
  PRIMARY KEY (id)
);

// ── Sector (retained for portfolio grouping) ──

CREATE NODE TABLE IF NOT EXISTS Sector(
  id STRING,
  name STRING,
  PRIMARY KEY (id)
);

// ── Core Relationships ──

// Entity is involved in an Event
CREATE REL TABLE IF NOT EXISTS INVOLVED_IN(
  FROM Entity TO Event
);

// Event derives a RiskSignal
CREATE REL TABLE IF NOT EXISTS DERIVED_RISK(
  FROM Event TO RiskSignal
);

// Event originates from an Article
CREATE REL TABLE IF NOT EXISTS FROM_ARTICLE(
  FROM Event TO Article
);

// RiskSignal belongs to an Entity
CREATE REL TABLE IF NOT EXISTS BELONGS_TO(
  FROM RiskSignal TO Entity
);

// ── Time Relationships ──

// Year contains Months
CREATE REL TABLE IF NOT EXISTS HAS_MONTH(
  FROM Year TO Month
);

// Event occurred in a Month
CREATE REL TABLE IF NOT EXISTS EVENT_IN_MONTH(
  FROM Event TO Month
);

// RiskSignal occurred in a Month
CREATE REL TABLE IF NOT EXISTS SIGNAL_IN_MONTH(
  FROM RiskSignal TO Month
);

// ── Sector Relationships ──

// Entity belongs to a Sector
CREATE REL TABLE IF NOT EXISTS IN_SECTOR(
  FROM Entity TO Sector
);

// ── Article ↔ Entity link (for direct mention tracking) ──

CREATE REL TABLE IF NOT EXISTS MENTIONS(
  FROM Article TO Entity
);

// ── Entity ↔ Entity affiliation (person → company) ──

CREATE REL TABLE IF NOT EXISTS AFFILIATED_WITH(
  FROM Entity TO Entity,
  role STRING
);

// ── Embedding pointer (LanceDB cross-reference) ──

CREATE NODE TABLE IF NOT EXISTS EmbeddingPointer(
  id STRING,
  article_id STRING,
  lance_table STRING,
  lance_key STRING,
  created_at STRING,
  PRIMARY KEY (id)
);

CREATE REL TABLE IF NOT EXISTS HAS_EMBEDDING(
  FROM Article TO EmbeddingPointer
);
