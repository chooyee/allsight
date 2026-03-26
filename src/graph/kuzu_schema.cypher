// ── Node Tables ──

CREATE NODE TABLE IF NOT EXISTS Institution(
  institution_id STRING,
  name STRING,
  country STRING,
  dsib_status STRING,
  PRIMARY KEY (institution_id)
);

CREATE NODE TABLE IF NOT EXISTS Sector(
  sector_id STRING,
  sector_name STRING,
  PRIMARY KEY (sector_id)
);

CREATE NODE TABLE IF NOT EXISTS Borrower(
  borrower_id STRING,
  borrower_name STRING,
  country STRING,
  sector_id STRING,
  PRIMARY KEY (borrower_id)
);

CREATE NODE TABLE IF NOT EXISTS NewsEvent(
  event_id STRING,
  title STRING,
  source STRING,
  date STRING,
  sentiment_score DOUBLE,
  url STRING,
  PRIMARY KEY (event_id)
);

CREATE NODE TABLE IF NOT EXISTS ImpactAssessment(
  impact_id STRING,
  impact_date STRING,
  source_event_id STRING,
  title STRING,
  category STRING,
  severity STRING,
  basel_lens STRING,
  rationale STRING,
  trigger_text STRING,
  trigger_entity STRING,
  PRIMARY KEY (impact_id)
);

CREATE NODE TABLE IF NOT EXISTS BorrowerSignal(
  signal_id STRING,
  signal_date STRING,
  action STRING,
  consequence STRING,
  impact_summary STRING,
  created_at STRING,
  PRIMARY KEY (signal_id)
);

CREATE NODE TABLE IF NOT EXISTS ArticleRiskSignal(
  signal_id STRING,
  signal_date STRING,
  source_event_id STRING,
  entity_type STRING,
  entity_name STRING,
  category STRING,
  severity STRING,
  rationale STRING,
  trigger_text STRING,
  created_at STRING,
  PRIMARY KEY (signal_id)
);

CREATE NODE TABLE IF NOT EXISTS ArticleAction(
  action_id STRING,
  action_date STRING,
  source_event_id STRING,
  entity_type STRING,
  entity_name STRING,
  summary STRING,
  date_reference STRING,
  trigger_text STRING,
  created_at STRING,
  PRIMARY KEY (action_id)
);

CREATE NODE TABLE IF NOT EXISTS ArticleConsequence(
  consequence_id STRING,
  consequence_date STRING,
  source_event_id STRING,
  summary STRING,
  severity STRING,
  category STRING,
  created_at STRING,
  PRIMARY KEY (consequence_id)
);

CREATE NODE TABLE IF NOT EXISTS SupervisoryAlert(
  alert_id STRING,
  alert_date STRING,
  bank_name STRING,
  borrower_name STRING,
  action STRING,
  consequence STRING,
  impact_summary STRING,
  risk_score DOUBLE,
  news_title STRING,
  news_source STRING,
  pillar3_reference STRING,
  status STRING,
  created_at STRING,
  PRIMARY KEY (alert_id)
);

CREATE NODE TABLE IF NOT EXISTS NewsMemoryPointer(
  pointer_id STRING,
  event_id STRING,
  lance_table STRING,
  lance_key STRING,
  created_at STRING,
  PRIMARY KEY (pointer_id)
);

// ── Relationship Tables ──

CREATE REL TABLE IF NOT EXISTS EXPOSED_TO_SECTOR(
  FROM Institution TO Sector,
  exposure_value DOUBLE,
  risk_weight DOUBLE,
  pillar3_reference STRING
);

CREATE REL TABLE IF NOT EXISTS EXPOSED_TO_BORROWER(
  FROM Institution TO Borrower,
  exposure_value DOUBLE,
  facility_type STRING,
  pillar3_reference STRING
);

CREATE REL TABLE IF NOT EXISTS BELONGS_TO_SECTOR(
  FROM Borrower TO Sector
);

CREATE REL TABLE IF NOT EXISTS MENTIONS_BORROWER(
  FROM NewsEvent TO Borrower
);

CREATE REL TABLE IF NOT EXISTS IMPACTS_SECTOR(
  FROM NewsEvent TO Sector
);

CREATE REL TABLE IF NOT EXISTS IMPACTS_BORROWER(
  FROM ImpactAssessment TO Borrower
);

CREATE REL TABLE IF NOT EXISTS IMPACTS_INSTITUTION(
  FROM ImpactAssessment TO Institution
);

CREATE REL TABLE IF NOT EXISTS HAS_SIGNAL(
  FROM Borrower TO BorrowerSignal
);

CREATE REL TABLE IF NOT EXISTS SIGNAL_FROM_NEWS(
  FROM BorrowerSignal TO NewsEvent
);

CREATE REL TABLE IF NOT EXISTS HAS_RISK_SIGNAL_BORROWER(
  FROM Borrower TO ArticleRiskSignal
);

CREATE REL TABLE IF NOT EXISTS HAS_ACTION_BORROWER(
  FROM Borrower TO ArticleAction
);

CREATE REL TABLE IF NOT EXISTS HAS_RISK_SIGNAL_PERSON(
  FROM ArticlePerson TO ArticleRiskSignal
);

CREATE REL TABLE IF NOT EXISTS HAS_ACTION_PERSON(
  FROM ArticlePerson TO ArticleAction
);

CREATE REL TABLE IF NOT EXISTS HAS_RISK_SIGNAL_COMPANY(
  FROM ArticleCompany TO ArticleRiskSignal
);

CREATE REL TABLE IF NOT EXISTS HAS_ACTION_COMPANY(
  FROM ArticleCompany TO ArticleAction
);

CREATE REL TABLE IF NOT EXISTS CREATES_RISK(
  FROM ArticleAction TO ArticleRiskSignal
);

CREATE REL TABLE IF NOT EXISTS RESULTS_IN_IMPACT(
  FROM ArticleRiskSignal TO ImpactAssessment
);

CREATE REL TABLE IF NOT EXISTS LEADS_TO_CONSEQUENCE(
  FROM ImpactAssessment TO ArticleConsequence
);

CREATE REL TABLE IF NOT EXISTS HAS_ALERT(
  FROM Institution TO SupervisoryAlert
);

CREATE REL TABLE IF NOT EXISTS ALERT_ON_BORROWER(
  FROM SupervisoryAlert TO Borrower
);

CREATE REL TABLE IF NOT EXISTS ALERT_FROM_NEWS(
  FROM SupervisoryAlert TO NewsEvent
);

CREATE REL TABLE IF NOT EXISTS HAS_MEMORY_POINTER(
  FROM NewsEvent TO NewsMemoryPointer
);

// ── Article Entity Tables ──

CREATE NODE TABLE IF NOT EXISTS ArticlePerson(
  person_id STRING,
  name STRING,
  role STRING,
  context STRING,
  PRIMARY KEY (person_id)
);

CREATE NODE TABLE IF NOT EXISTS ArticleCompany(
  company_id STRING,
  name STRING,
  role STRING,
  context STRING,
  PRIMARY KEY (company_id)
);

CREATE REL TABLE IF NOT EXISTS MENTIONS_PERSON(
  FROM NewsEvent TO ArticlePerson
);

CREATE REL TABLE IF NOT EXISTS MENTIONS_COMPANY(
  FROM NewsEvent TO ArticleCompany
);
CREATE REL TABLE IF NOT EXISTS IMPACTS_PERSON(
  FROM ImpactAssessment TO ArticlePerson
);
CREATE REL TABLE IF NOT EXISTS IMPACTS_COMPANY(
  FROM ImpactAssessment TO ArticleCompany
);

// ── OSINT Node Tables ──

CREATE NODE TABLE IF NOT EXISTS Personnel(
  personnel_id STRING,
  name STRING,
  role STRING,
  context STRING,
  source_url STRING,
  discovered_at STRING,
  PRIMARY KEY (personnel_id)
);

CREATE NODE TABLE IF NOT EXISTS Partner(
  partner_id STRING,
  name STRING,
  relationship STRING,
  context STRING,
  source_url STRING,
  discovered_at STRING,
  PRIMARY KEY (partner_id)
);

CREATE NODE TABLE IF NOT EXISTS Subsidiary(
  subsidiary_id STRING,
  name STRING,
  type STRING,
  context STRING,
  source_url STRING,
  discovered_at STRING,
  PRIMARY KEY (subsidiary_id)
);

CREATE NODE TABLE IF NOT EXISTS OsintEvent(
  osint_event_id STRING,
  type STRING,
  summary STRING,
  source_url STRING,
  discovered_at STRING,
  PRIMARY KEY (osint_event_id)
);

// ── OSINT Relationship Tables ──

CREATE REL TABLE IF NOT EXISTS HAS_PERSONNEL(
  FROM Institution TO Personnel
);

CREATE REL TABLE IF NOT EXISTS HAS_PARTNER(
  FROM Institution TO Partner
);

CREATE REL TABLE IF NOT EXISTS HAS_SUBSIDIARY(
  FROM Institution TO Subsidiary
);

CREATE REL TABLE IF NOT EXISTS HAS_OSINT_EVENT(
  FROM Institution TO OsintEvent
);

// ── Migrations ──
// Safe to re-run: "already has property" errors are ignored at startup.
// Every non-PK column is listed so any schema version gets fully patched.

// ImpactAssessment
ALTER TABLE ImpactAssessment ADD impact_date STRING DEFAULT '';
ALTER TABLE ImpactAssessment ADD source_event_id STRING DEFAULT '';
ALTER TABLE ImpactAssessment ADD title STRING DEFAULT '';
ALTER TABLE ImpactAssessment ADD category STRING DEFAULT '';
ALTER TABLE ImpactAssessment ADD severity STRING DEFAULT '';
ALTER TABLE ImpactAssessment ADD basel_lens STRING DEFAULT '';
ALTER TABLE ImpactAssessment ADD rationale STRING DEFAULT '';
ALTER TABLE ImpactAssessment ADD trigger_text STRING DEFAULT '';
ALTER TABLE ImpactAssessment ADD trigger_entity STRING DEFAULT '';

// ArticleRiskSignal
ALTER TABLE ArticleRiskSignal ADD signal_date STRING DEFAULT '';
ALTER TABLE ArticleRiskSignal ADD source_event_id STRING DEFAULT '';
ALTER TABLE ArticleRiskSignal ADD entity_type STRING DEFAULT '';
ALTER TABLE ArticleRiskSignal ADD entity_name STRING DEFAULT '';
ALTER TABLE ArticleRiskSignal ADD category STRING DEFAULT '';
ALTER TABLE ArticleRiskSignal ADD severity STRING DEFAULT '';
ALTER TABLE ArticleRiskSignal ADD rationale STRING DEFAULT '';
ALTER TABLE ArticleRiskSignal ADD trigger_text STRING DEFAULT '';
ALTER TABLE ArticleRiskSignal ADD created_at STRING DEFAULT '';

// ArticleAction
ALTER TABLE ArticleAction ADD action_date STRING DEFAULT '';
ALTER TABLE ArticleAction ADD source_event_id STRING DEFAULT '';
ALTER TABLE ArticleAction ADD entity_type STRING DEFAULT '';
ALTER TABLE ArticleAction ADD entity_name STRING DEFAULT '';
ALTER TABLE ArticleAction ADD summary STRING DEFAULT '';
ALTER TABLE ArticleAction ADD date_reference STRING DEFAULT '';
ALTER TABLE ArticleAction ADD trigger_text STRING DEFAULT '';
ALTER TABLE ArticleAction ADD created_at STRING DEFAULT '';

// ArticleConsequence
ALTER TABLE ArticleConsequence ADD consequence_date STRING DEFAULT '';
ALTER TABLE ArticleConsequence ADD source_event_id STRING DEFAULT '';
ALTER TABLE ArticleConsequence ADD summary STRING DEFAULT '';
ALTER TABLE ArticleConsequence ADD severity STRING DEFAULT '';
ALTER TABLE ArticleConsequence ADD category STRING DEFAULT '';
ALTER TABLE ArticleConsequence ADD created_at STRING DEFAULT '';
