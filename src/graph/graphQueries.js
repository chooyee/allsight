import { query } from "./graphClient.js";

function slugArticleEntityName(name = "") {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
}

export function buildArticlePersonId(eventId, name) {
  return `ap-${eventId}-${slugArticleEntityName(name)}`;
}

export function buildArticleCompanyId(eventId, name) {
  return `ac-${eventId}-${slugArticleEntityName(name)}`;
}

function aggregateImpactDetails(impactRows, impactPersonRows, impactCompanyRows) {
  const impactMap = new Map();

  for (const row of impactRows) {
    const existing = impactMap.get(row.id);
    if (existing) {
      if (row.borrower_id && !existing.linked_borrowers.some((borrower) => borrower.id === row.borrower_id)) {
        existing.linked_borrowers.push({ id: row.borrower_id, name: row.borrower_name });
      }
      continue;
    }

    impactMap.set(row.id, {
      ...row,
      linked_borrowers: row.borrower_id ? [{ id: row.borrower_id, name: row.borrower_name }] : [],
      linked_persons: [],
      linked_companies: [],
    });
  }

  for (const row of impactPersonRows) {
    const impact = impactMap.get(row.impact_id);
    if (!impact) continue;
    if (!impact.linked_persons.some((person) => person.id === row.person_id)) {
      impact.linked_persons.push({ id: row.person_id, name: row.name, role: row.role, context: row.context });
    }
  }

  for (const row of impactCompanyRows) {
    const impact = impactMap.get(row.impact_id);
    if (!impact) continue;
    if (!impact.linked_companies.some((company) => company.id === row.company_id)) {
      impact.linked_companies.push({ id: row.company_id, name: row.name, role: row.role, context: row.context });
    }
  }

  return [...impactMap.values()];
}

function aggregateActionDetails(actionRows, actionBorrowerRows, actionPersonRows, actionCompanyRows) {
  const actionMap = new Map();

  for (const row of actionRows) {
    const existing = actionMap.get(row.id);
    if (existing) continue;

    actionMap.set(row.id, {
      ...row,
      linked_borrowers: [],
      linked_persons: [],
      linked_companies: [],
    });
  }

  for (const row of actionBorrowerRows) {
    const action = actionMap.get(row.action_id);
    if (!action || !row.borrower_id) continue;
    if (!action.linked_borrowers.some((borrower) => borrower.id === row.borrower_id)) {
      action.linked_borrowers.push({ id: row.borrower_id, name: row.borrower_name });
    }
  }

  for (const row of actionPersonRows) {
    const action = actionMap.get(row.action_id);
    if (!action || !row.person_id) continue;
    if (!action.linked_persons.some((person) => person.id === row.person_id)) {
      action.linked_persons.push({ id: row.person_id, name: row.name, role: row.role, context: row.context });
    }
  }

  for (const row of actionCompanyRows) {
    const action = actionMap.get(row.action_id);
    if (!action || !row.company_id) continue;
    if (!action.linked_companies.some((company) => company.id === row.company_id)) {
      action.linked_companies.push({ id: row.company_id, name: row.name, role: row.role, context: row.context });
    }
  }

  return [...actionMap.values()];
}

function dedupeById(rows = []) {
  return [...new Map(rows.filter((row) => row?.id).map((row) => [row.id, row])).values()];
}

async function listArticleActions(limit = 200) {
  return query(
    `MATCH (a:ArticleAction)
     RETURN a.action_id AS id, a.action_date AS action_date, a.source_event_id AS source_event_id, a.entity_type AS entity_type,
            a.entity_name AS entity_name, a.summary AS summary, a.date_reference AS date_reference, a.trigger_text AS trigger_text
     LIMIT ${Number(limit)}`
  );
}

async function listArticleRiskSignals(limit = 200) {
  return query(
    `MATCH (s:ArticleRiskSignal)
     RETURN s.signal_id AS id, s.signal_date AS signal_date, s.source_event_id AS source_event_id, s.entity_type AS entity_type,
            s.entity_name AS entity_name, s.category AS category, s.severity AS severity,
            s.rationale AS rationale, s.trigger_text AS trigger_text
     LIMIT ${Number(limit)}`
  );
}

async function listArticleConsequences(limit = 200) {
  return query(
    `MATCH (c:ArticleConsequence)
     RETURN c.consequence_id AS id, c.consequence_date AS consequence_date, c.source_event_id AS source_event_id, c.summary AS summary, c.severity AS severity, c.category AS category
     LIMIT ${Number(limit)}`
  );
}

/** Return all institutions in the graph. */
export async function listInstitutions() {
  return query(
    `MATCH (i:Institution)
     RETURN i.institution_id AS id, i.name AS name, i.country AS country, i.dsib_status AS dsib_status
     ORDER BY i.name ASC`
  );
}

/** Return all borrowers in the graph. */
export async function listBorrowers() {
  return query(
    `MATCH (b:Borrower)
     RETURN b.borrower_id AS id, b.borrower_name AS name, b.country AS country, b.sector_id AS sector_id
     ORDER BY b.borrower_name ASC`
  );
}

/** Return all sectors in the graph. */
export async function listSectors() {
  return query(
    `MATCH (s:Sector)
     RETURN s.sector_id AS id, s.sector_name AS name
     ORDER BY s.sector_name ASC`
  );
}

/** Return all news events in the graph. */
export async function listNewsEvents(limit = 50) {
  return query(
    `MATCH (n:NewsEvent)
     RETURN n.event_id AS id, n.title AS title, n.source AS source,
            n.date AS date, n.sentiment_score AS sentiment_score, n.url AS url
     ORDER BY n.date DESC
     LIMIT ${Number(limit)}`
  );
}

/** Return all impact assessments in the graph. */
export async function listImpactAssessments(limit = 100) {
  return query(
    `MATCH (i:ImpactAssessment)
     RETURN i.impact_id AS id, i.impact_date AS impact_date, i.source_event_id AS source_event_id, i.title AS title, i.category AS category,
            i.severity AS severity, i.basel_lens AS basel_lens, i.rationale AS rationale,
            i.trigger_text AS trigger_text, i.trigger_entity AS trigger_entity
     LIMIT ${Number(limit)}`
  );
}

/** Return recent supervisory alerts in the graph. */
export async function listSupervisoryAlerts(limit = 100) {
  return query(
    `MATCH (a:SupervisoryAlert)
     RETURN a.alert_id AS id, a.alert_date AS alert_date, a.bank_name AS bank,
            a.borrower_name AS borrower, a.risk_score AS risk_score,
            a.news_title AS news_title, a.news_source AS news_source,
            a.status AS status, a.consequence AS consequence,
            a.impact_summary AS impact_summary, a.pillar3_reference AS pillar3_reference
     ORDER BY a.created_at DESC
     LIMIT ${Number(limit)}`
  );
}

/** Return nodes and edges for graph visualization. */
export async function getGraphSnapshot() {
  const [institutions, borrowers, sectors, newsEvents, impacts, supervisoryAlerts, borrowerSignals, articleActions, articleRiskSignals, articleConsequences, newsPointers, exposureEdges, sectorEdges, borrowerSectorEdges, newsMentionEdges, newsSectorEdges, impactBorrowerEdges, impactInstitutionEdges, impactPersonEdges, impactCompanyEdges, impactConsequenceEdges, borrowerSignalEdges, signalNewsEdges, articleActionBorrowerEdges, articleActionPersonEdges, articleActionCompanyEdges, articleActionRiskEdges, articleRiskBorrowerEdges, articleRiskPersonEdges, articleRiskCompanyEdges, articleRiskImpactEdges, bankAlertEdges, alertBorrowerEdges, alertNewsEdges, newsPointerEdges, personnel, partners, subsidiaries, osintEvents, personnelEdges, partnerEdges, subsidiaryEdges, osintEventEdges, articlePersons, articleCompanies, articlePersonEdges, articleCompanyEdges] = await Promise.all([
    listInstitutions(),
    listBorrowers(),
    listSectors(),
    listNewsEvents(100),
    listImpactAssessments(100),
    listSupervisoryAlerts(200),
    query(
      `MATCH (s:BorrowerSignal)
       RETURN s.signal_id AS id, s.signal_date AS signal_date, s.action AS action,
              s.consequence AS consequence, s.impact_summary AS impact_summary`
    ),
    listArticleActions(),
    listArticleRiskSignals(),
    listArticleConsequences(),
    query(
      `MATCH (p:NewsMemoryPointer)
       RETURN p.pointer_id AS id, p.event_id AS event_id,
              p.lance_table AS lance_table, p.lance_key AS lance_key`
    ),
    query(
      `MATCH (i:Institution)-[e:EXPOSED_TO_BORROWER]->(b:Borrower)
       RETURN i.institution_id AS source, b.borrower_id AS target,
              e.exposure_value AS exposure, e.facility_type AS facility,
              e.pillar3_reference AS reference`
    ),
    query(
      `MATCH (i:Institution)-[e:EXPOSED_TO_SECTOR]->(s:Sector)
       RETURN i.institution_id AS source, s.sector_id AS target,
              e.exposure_value AS exposure, e.risk_weight AS risk_weight,
              e.pillar3_reference AS reference`
    ),
    query(
      `MATCH (b:Borrower)-[:BELONGS_TO_SECTOR]->(s:Sector)
       RETURN b.borrower_id AS source, s.sector_id AS target`
    ),
    query(
      `MATCH (n:NewsEvent)-[:MENTIONS_BORROWER]->(b:Borrower)
       RETURN n.event_id AS source, b.borrower_id AS target`
    ),
    query(
      `MATCH (n:NewsEvent)-[:IMPACTS_SECTOR]->(s:Sector)
       RETURN n.event_id AS source, s.sector_id AS target`
    ),
    query(
      `MATCH (i:ImpactAssessment)-[:IMPACTS_BORROWER]->(b:Borrower)
       RETURN i.impact_id AS source, b.borrower_id AS target`
    ),
    query(
      `MATCH (i:ImpactAssessment)-[:IMPACTS_INSTITUTION]->(n:Institution)
       RETURN i.impact_id AS source, n.institution_id AS target`
    ),
    query(
      `MATCH (i:ImpactAssessment)-[:IMPACTS_PERSON]->(p:ArticlePerson)
       RETURN i.impact_id AS source, p.person_id AS target`
    ),
    query(
      `MATCH (i:ImpactAssessment)-[:IMPACTS_COMPANY]->(c:ArticleCompany)
       RETURN i.impact_id AS source, c.company_id AS target`
    ),
    query(
      `MATCH (i:ImpactAssessment)-[:LEADS_TO_CONSEQUENCE]->(c:ArticleConsequence)
       RETURN i.impact_id AS source, c.consequence_id AS target`
    ),
    query(
      `MATCH (b:Borrower)-[:HAS_SIGNAL]->(s:BorrowerSignal)
       RETURN b.borrower_id AS source, s.signal_id AS target`
    ),
    query(
      `MATCH (s:BorrowerSignal)-[:SIGNAL_FROM_NEWS]->(n:NewsEvent)
       RETURN s.signal_id AS source, n.event_id AS target`
    ),
    query(
      `MATCH (b:Borrower)-[:HAS_ACTION_BORROWER]->(a:ArticleAction)
       RETURN b.borrower_id AS source, a.action_id AS target`
    ),
    query(
      `MATCH (p:ArticlePerson)-[:HAS_ACTION_PERSON]->(a:ArticleAction)
       RETURN p.person_id AS source, a.action_id AS target`
    ),
    query(
      `MATCH (c:ArticleCompany)-[:HAS_ACTION_COMPANY]->(a:ArticleAction)
       RETURN c.company_id AS source, a.action_id AS target`
    ),
    query(
      `MATCH (a:ArticleAction)-[:CREATES_RISK]->(s:ArticleRiskSignal)
       RETURN a.action_id AS source, s.signal_id AS target`
    ),
    query(
      `MATCH (b:Borrower)-[:HAS_RISK_SIGNAL_BORROWER]->(s:ArticleRiskSignal)
       RETURN b.borrower_id AS source, s.signal_id AS target`
    ),
    query(
      `MATCH (p:ArticlePerson)-[:HAS_RISK_SIGNAL_PERSON]->(s:ArticleRiskSignal)
       RETURN p.person_id AS source, s.signal_id AS target`
    ),
    query(
      `MATCH (c:ArticleCompany)-[:HAS_RISK_SIGNAL_COMPANY]->(s:ArticleRiskSignal)
       RETURN c.company_id AS source, s.signal_id AS target`
    ),
    query(
      `MATCH (s:ArticleRiskSignal)-[:RESULTS_IN_IMPACT]->(i:ImpactAssessment)
       RETURN s.signal_id AS source, i.impact_id AS target`
    ),
    query(
      `MATCH (i:Institution)-[:HAS_ALERT]->(a:SupervisoryAlert)
       RETURN i.institution_id AS source, a.alert_id AS target`
    ),
    query(
      `MATCH (a:SupervisoryAlert)-[:ALERT_ON_BORROWER]->(b:Borrower)
       RETURN a.alert_id AS source, b.borrower_id AS target`
    ),
    query(
      `MATCH (a:SupervisoryAlert)-[:ALERT_FROM_NEWS]->(n:NewsEvent)
       RETURN a.alert_id AS source, n.event_id AS target`
    ),
    query(
      `MATCH (n:NewsEvent)-[:HAS_MEMORY_POINTER]->(p:NewsMemoryPointer)
       RETURN n.event_id AS source, p.pointer_id AS target`
    ),
    // OSINT nodes
    query(`MATCH (p:Personnel) RETURN p.personnel_id AS id, p.name AS name, p.role AS role, p.context AS context, p.source_url AS source_url`),
    query(`MATCH (p:Partner) RETURN p.partner_id AS id, p.name AS name, p.relationship AS relationship, p.context AS context, p.source_url AS source_url`),
    query(`MATCH (s:Subsidiary) RETURN s.subsidiary_id AS id, s.name AS name, s.type AS type, s.context AS context, s.source_url AS source_url`),
    query(`MATCH (e:OsintEvent) RETURN e.osint_event_id AS id, e.type AS type, e.summary AS summary, e.source_url AS source_url`),
    // OSINT edges
    query(`MATCH (i:Institution)-[:HAS_PERSONNEL]->(p:Personnel) RETURN i.institution_id AS source, p.personnel_id AS target`),
    query(`MATCH (i:Institution)-[:HAS_PARTNER]->(p:Partner) RETURN i.institution_id AS source, p.partner_id AS target`),
    query(`MATCH (i:Institution)-[:HAS_SUBSIDIARY]->(s:Subsidiary) RETURN i.institution_id AS source, s.subsidiary_id AS target`),
    query(`MATCH (i:Institution)-[:HAS_OSINT_EVENT]->(e:OsintEvent) RETURN i.institution_id AS source, e.osint_event_id AS target`),
    // Article entity nodes
    query(`MATCH (p:ArticlePerson) RETURN p.person_id AS id, p.name AS name, p.role AS role, p.context AS context`),
    query(`MATCH (c:ArticleCompany) RETURN c.company_id AS id, c.name AS name, c.role AS role, c.context AS context`),
    // Article entity edges
    query(`MATCH (n:NewsEvent)-[:MENTIONS_PERSON]->(p:ArticlePerson) RETURN n.event_id AS source, p.person_id AS target`),
    query(`MATCH (n:NewsEvent)-[:MENTIONS_COMPANY]->(c:ArticleCompany) RETURN n.event_id AS source, c.company_id AS target`),
  ]);

  const nodes = [
    ...institutions.map((row) => ({ id: row.id, label: row.name, type: "institution", meta: row })),
    ...borrowers.map((row) => ({ id: row.id, label: row.name, type: "borrower", meta: row })),
    ...sectors.map((row) => ({ id: row.id, label: row.name, type: "sector", meta: row })),
    ...newsEvents.map((row) => ({ id: row.id, label: row.title, type: "news", meta: row })),
    ...impacts.map((row) => ({ id: row.id, label: row.title, type: "impact", meta: row })),
    ...supervisoryAlerts.map((row) => ({ id: row.id, label: `${row.bank} ${row.borrower}`, type: "alert", meta: row })),
    ...borrowerSignals.map((row) => ({ id: row.id, label: row.action || "Borrower signal", type: "signal", meta: row })),
    ...articleActions.map((row) => ({ id: row.id, label: row.summary || row.entity_name || "Action", type: "article-action", meta: row })),
    ...articleRiskSignals.map((row) => ({ id: row.id, label: row.entity_name || row.category || "Risk signal", type: "article-risk-signal", meta: row })),
    ...articleConsequences.map((row) => ({ id: row.id, label: row.summary || row.category || "Consequence", type: "article-consequence", meta: row })),
    ...newsPointers.map((row) => ({ id: row.id, label: `${row.lance_table}:${row.lance_key}`, type: "memory-pointer", meta: row })),
    ...personnel.map((row) => ({ id: row.id, label: row.name, type: "personnel", meta: row })),
    ...partners.map((row) => ({ id: row.id, label: row.name, type: "partner", meta: row })),
    ...subsidiaries.map((row) => ({ id: row.id, label: row.name, type: "subsidiary", meta: row })),
    ...osintEvents.map((row) => ({ id: row.id, label: row.summary?.slice(0, 50) || row.type, type: "osint-event", meta: row })),
    ...articlePersons.map((row) => ({ id: row.id, label: row.name, type: "article-person", meta: row })),
    ...articleCompanies.map((row) => ({ id: row.id, label: row.name, type: "article-company", meta: row })),
  ];

  const edges = [
    ...exposureEdges.map((row, index) => ({ id: `exp-b-${index}`, type: "bank-borrower", ...row })),
    ...sectorEdges.map((row, index) => ({ id: `exp-s-${index}`, type: "bank-sector", ...row })),
    ...borrowerSectorEdges.map((row, index) => ({ id: `sector-link-${index}`, type: "borrower-sector", ...row })),
    ...newsMentionEdges.map((row, index) => ({ id: `news-link-${index}`, type: "borrower-news", ...row })),
    ...newsSectorEdges.map((row, index) => ({ id: `news-sector-${index}`, type: "news-sector", ...row })),
    ...impactBorrowerEdges.map((row, index) => ({ id: `impact-borrower-${index}`, type: "impact-borrower", ...row })),
    ...impactInstitutionEdges.map((row, index) => ({ id: `impact-institution-${index}`, type: "impact-institution", ...row })),
    ...impactPersonEdges.map((row, index) => ({ id: `impact-person-${index}`, type: "impact-person", ...row })),
    ...impactCompanyEdges.map((row, index) => ({ id: `impact-company-${index}`, type: "impact-company", ...row })),
    ...impactConsequenceEdges.map((row, index) => ({ id: `impact-consequence-${index}`, type: "impact-consequence", ...row })),
    ...borrowerSignalEdges.map((row, index) => ({ id: `borrower-signal-${index}`, type: "borrower-signal", ...row })),
    ...signalNewsEdges.map((row, index) => ({ id: `signal-news-${index}`, type: "signal-news", ...row })),
    ...articleActionBorrowerEdges.map((row, index) => ({ id: `article-action-borrower-${index}`, type: "article-action-borrower", ...row })),
    ...articleActionPersonEdges.map((row, index) => ({ id: `article-action-person-${index}`, type: "article-action-person", ...row })),
    ...articleActionCompanyEdges.map((row, index) => ({ id: `article-action-company-${index}`, type: "article-action-company", ...row })),
    ...articleActionRiskEdges.map((row, index) => ({ id: `article-action-risk-${index}`, type: "article-action-risk", ...row })),
    ...articleRiskBorrowerEdges.map((row, index) => ({ id: `article-risk-borrower-${index}`, type: "article-risk-borrower", ...row })),
    ...articleRiskPersonEdges.map((row, index) => ({ id: `article-risk-person-${index}`, type: "article-risk-person", ...row })),
    ...articleRiskCompanyEdges.map((row, index) => ({ id: `article-risk-company-${index}`, type: "article-risk-company", ...row })),
    ...articleRiskImpactEdges.map((row, index) => ({ id: `article-risk-impact-${index}`, type: "article-risk-impact", ...row })),
    ...bankAlertEdges.map((row, index) => ({ id: `bank-alert-${index}`, type: "bank-alert", ...row })),
    ...alertBorrowerEdges.map((row, index) => ({ id: `alert-borrower-${index}`, type: "alert-borrower", ...row })),
    ...alertNewsEdges.map((row, index) => ({ id: `alert-news-${index}`, type: "alert-news", ...row })),
    ...newsPointerEdges.map((row, index) => ({ id: `news-pointer-${index}`, type: "news-pointer", ...row })),
    ...personnelEdges.map((row, index) => ({ id: `personnel-${index}`, type: "bank-personnel", ...row })),
    ...partnerEdges.map((row, index) => ({ id: `partner-${index}`, type: "bank-partner", ...row })),
    ...subsidiaryEdges.map((row, index) => ({ id: `subsidiary-${index}`, type: "bank-subsidiary", ...row })),
    ...osintEventEdges.map((row, index) => ({ id: `osint-event-${index}`, type: "bank-osint-event", ...row })),
    ...articlePersonEdges.map((row, index) => ({ id: `art-person-${index}`, type: "news-article-person", ...row })),
    ...articleCompanyEdges.map((row, index) => ({ id: `art-company-${index}`, type: "news-article-company", ...row })),
  ];

  return { nodes, edges };
}

/** Find all institutions exposed to a specific borrower. */
export async function findExposedBanks(borrowerName) {
  return query(
    `MATCH (b:Borrower)<-[e:EXPOSED_TO_BORROWER]-(i:Institution)
     WHERE b.borrower_name = $name
     RETURN i.name AS bank, e.exposure_value AS exposure,
            e.facility_type AS facility, e.pillar3_reference AS reference`,
    { name: borrowerName }
  );
}

/** Find all borrowers in a sector with their exposing institutions. */
export async function findSectorConcentration(sectorName) {
  return query(
    `MATCH (i:Institution)-[e:EXPOSED_TO_BORROWER]->(b:Borrower)-[:BELONGS_TO_SECTOR]->(s:Sector)
     WHERE s.sector_name = $sector
     RETURN i.name AS bank, b.borrower_name AS borrower,
            e.exposure_value AS exposure
     ORDER BY e.exposure_value DESC`,
    { sector: sectorName }
  );
}

/** Find cross-bank exposure overlap — borrowers shared by multiple banks. */
export async function findCrossBankOverlap() {
  return query(
    `MATCH (i1:Institution)-[e1:EXPOSED_TO_BORROWER]->(b:Borrower)<-[e2:EXPOSED_TO_BORROWER]-(i2:Institution)
     WHERE i1.institution_id <> i2.institution_id
     RETURN b.borrower_name AS borrower,
            i1.name AS bank1, e1.exposure_value AS exposure1,
            i2.name AS bank2, e2.exposure_value AS exposure2`
  );
}

/** Find cross-bank overlap for a specific borrower. */
export async function findBorrowerOverlap(borrowerName) {
  return query(
    `MATCH (i1:Institution)-[e1:EXPOSED_TO_BORROWER]->(b:Borrower)<-[e2:EXPOSED_TO_BORROWER]-(i2:Institution)
     WHERE i1.institution_id <> i2.institution_id AND b.borrower_name = $borrower
     RETURN b.borrower_name AS borrower,
            i1.name AS bank1, e1.exposure_value AS exposure1,
            i2.name AS bank2, e2.exposure_value AS exposure2`,
    { borrower: borrowerName }
  );
}

/** Get all sectors for an institution with exposure details. */
export async function getBankSectors(bankName) {
  return query(
    `MATCH (i:Institution)-[e:EXPOSED_TO_SECTOR]->(s:Sector)
     WHERE i.name = $bank
     RETURN s.sector_name AS sector, s.sector_id AS id,
            e.exposure_value AS exposure, e.risk_weight AS risk_weight`,
    { bank: bankName }
  );
}

/** Get all borrowers for an institution. */
export async function getBankBorrowers(bankName) {
  return query(
    `MATCH (i:Institution)-[e:EXPOSED_TO_BORROWER]->(b:Borrower)
     WHERE i.name = $bank
     RETURN b.borrower_name AS borrower, b.borrower_id AS id,
            e.exposure_value AS exposure, b.sector_id AS sector`,
    { bank: bankName }
  );
}

/** Get bank borrowers with borrower signal counts. */
export async function getBankBorrowersWithSignals(bankName) {
  return query(
    `MATCH (i:Institution)-[e:EXPOSED_TO_BORROWER]->(b:Borrower)
     WHERE i.name = $bank
     OPTIONAL MATCH (b)-[:HAS_SIGNAL]->(s:BorrowerSignal)
     RETURN b.borrower_name AS borrower, b.borrower_id AS id,
            e.exposure_value AS exposure, b.sector_id AS sector,
            count(s) AS signal_count
     ORDER BY exposure DESC`,
    { bank: bankName }
  );
}

/** Get alerts for a bank from the graph. */
export async function getBankSupervisoryAlerts(bankName) {
  return query(
    `MATCH (i:Institution {name: $bank})-[:HAS_ALERT]->(a:SupervisoryAlert)
     OPTIONAL MATCH (a)-[:ALERT_FROM_NEWS]->(n:NewsEvent)
     RETURN a.alert_id AS id, a.alert_date AS date, a.bank_name AS bank,
            a.borrower_name AS borrower, a.risk_score AS risk_score,
            a.news_title AS news_title, a.news_source AS news_source,
            a.consequence AS consequence, a.impact_summary AS impact_summary,
            a.status AS status, a.pillar3_reference AS pillar3_reference,
            n.event_id AS event_id
     ORDER BY a.created_at DESC`,
    { bank: bankName }
  );
}

/** Get all news events linked to a borrower. */
export async function getBorrowerNews(borrowerName) {
  return query(
    `MATCH (n:NewsEvent)-[:MENTIONS_BORROWER]->(b:Borrower)
     WHERE b.borrower_name = $name
     RETURN n.title AS title, n.source AS source, n.date AS date,
            n.sentiment_score AS sentiment, n.url AS url
     ORDER BY n.date DESC`,
    { name: borrowerName }
  );
}

/** Get LanceDB memory pointers for a news event. */
export async function getNewsMemoryPointers(eventId) {
  return query(
    `MATCH (n:NewsEvent {event_id: $eventId})-[:HAS_MEMORY_POINTER]->(p:NewsMemoryPointer)
     RETURN p.pointer_id AS pointer_id, p.lance_table AS lance_table, p.lance_key AS lance_key`,
    { eventId }
  );
}

/** Return all news memory pointers in the graph. */
export async function listNewsMemoryPointers(limit = 200) {
  return query(
    `MATCH (n:NewsEvent)-[:HAS_MEMORY_POINTER]->(p:NewsMemoryPointer)
     RETURN n.event_id AS event_id, n.title AS title, n.date AS date,
            p.pointer_id AS pointer_id, p.lance_table AS lance_table, p.lance_key AS lance_key
     ORDER BY n.date DESC
     LIMIT ${Number(limit)}`
  );
}

/** Return borrower signal timeline rows across institutions. */
export async function listBorrowerSignalTimeline(limit = 500) {
  return query(
    `MATCH (i:Institution)-[:EXPOSED_TO_BORROWER]->(b:Borrower)-[:HAS_SIGNAL]->(s:BorrowerSignal)
     OPTIONAL MATCH (s)-[:SIGNAL_FROM_NEWS]->(n:NewsEvent)
     RETURN i.name AS bank, b.borrower_name AS borrower, b.borrower_id AS borrower_id,
            s.signal_id AS signal_id, s.signal_date AS signal_date,
            s.action AS action, s.consequence AS consequence,
            s.impact_summary AS impact_summary,
            n.event_id AS event_id
     ORDER BY s.signal_date DESC, s.created_at DESC
     LIMIT ${Number(limit)}`
  );
}

/** Get systemic neighborhood for a borrower across banks, sector, and linked news. */
export async function getBorrowerNeighborhood(borrowerName) {
  const [banks, news, overlaps] = await Promise.all([
    findExposedBanks(borrowerName),
    getBorrowerNews(borrowerName),
    findBorrowerOverlap(borrowerName),
  ]);

  return { banks, news, overlaps };
}

function getNodeTypeAndPredicate(nodeId) {
  if (nodeId.startsWith("inst-")) return { type: "Institution", predicate: `i.institution_id = $nodeId`, alias: "i" };
  if (nodeId.startsWith("borrower-")) return { type: "Borrower", predicate: `b.borrower_id = $nodeId`, alias: "b" };
  if (nodeId.startsWith("sector-")) return { type: "Sector", predicate: `s.sector_id = $nodeId`, alias: "s" };
  if (nodeId.startsWith("news-")) return { type: "NewsEvent", predicate: `n.event_id = $nodeId`, alias: "n" };
  if (nodeId.startsWith("impact-")) return { type: "ImpactAssessment", predicate: `ia.impact_id = $nodeId`, alias: "ia" };
  throw new Error(`Unsupported node id: ${nodeId}`);
}

/** Fetch graph neighborhood for a specific node id. */
export async function getNodeNeighborhood(nodeId) {
  const snapshot = await getGraphSnapshot();
  const relevantEdges = snapshot.edges.filter((edge) => edge.source === nodeId || edge.target === nodeId);
  const relatedIds = new Set([nodeId, ...relevantEdges.map((edge) => edge.source), ...relevantEdges.map((edge) => edge.target)]);
  const nodes = snapshot.nodes.filter((node) => relatedIds.has(node.id));
  return { nodes, edges: relevantEdges };
}

/** Execute a read-only Kuzu query with a safety guard. */
export async function runReadOnlyGraphQuery(cypher) {
  const normalized = cypher.trim().toUpperCase();
  const forbidden = ["CREATE ", "MERGE ", "SET ", "DELETE ", "DROP ", "REMOVE ", "CALL DB", "COPY "];
  if (forbidden.some((token) => normalized.includes(token))) {
    throw new Error("Only read-only Cypher queries are allowed.");
  }

  // Kuzu does not implement Neo4j's type(r) helper.
  if (/\bTYPE\s*\(/i.test(cypher)) {
    throw new Error(
      "Kuzu does not support type(r). Use explicit relationship labels (for example [r:EXPOSED_TO_BORROWER]) and return a literal relation name."
    );
  }

  return query(cypher);
}

/** Get the exposure edge details for a specific bank-borrower pair. */
export async function getExposureDetails(bankName, borrowerName) {
  const rows = await query(
    `MATCH (i:Institution)-[e:EXPOSED_TO_BORROWER]->(b:Borrower)
     WHERE i.name = $bank AND b.borrower_name = $borrower
     RETURN e.exposure_value AS exposure, e.facility_type AS facility,
            e.pillar3_reference AS reference`,
    { bank: bankName, borrower: borrowerName }
  );
  return rows[0] || null;
}

/** Get sector risk weight for a bank-sector pair. */
export async function getSectorRiskWeight(bankName, sectorName) {
  const rows = await query(
    `MATCH (i:Institution)-[e:EXPOSED_TO_SECTOR]->(s:Sector)
     WHERE i.name = $bank AND s.sector_name = $sector
     RETURN e.risk_weight AS risk_weight, e.exposure_value AS exposure`,
    { bank: bankName, sector: sectorName }
  );
  return rows[0] || null;
}

// ── V2 API Functions ──

/** Get the full causation chain for an entity: events → impacts → signals → alerts. */
export async function getCausationChain(entityId) {
  const prefix = entityId.split("-")[0];

  if (prefix === "borrower") {
    const [borrowerRows, events, impacts, signals, alerts, impactEdges, signalNewsEdges, alertEdges] = await Promise.all([
      query(`MATCH (b:Borrower {borrower_id: $id}) RETURN b.borrower_id AS id, b.borrower_name AS name, b.sector_id AS sector_id`, { id: entityId }),
      query(`MATCH (n:NewsEvent)-[:MENTIONS_BORROWER]->(b:Borrower {borrower_id: $id})
             RETURN n.event_id AS id, n.title AS title, n.source AS source, n.date AS date, n.sentiment_score AS sentiment_score, n.url AS url
             ORDER BY n.date DESC`, { id: entityId }),
      query(`MATCH (b:Borrower {borrower_id: $id})-[:HAS_ACTION_BORROWER]->(a:ArticleAction)-[:CREATES_RISK]->(:ArticleRiskSignal)-[:RESULTS_IN_IMPACT]->(ia:ImpactAssessment)
             OPTIONAL MATCH (n:NewsEvent {event_id: ia.source_event_id})
             RETURN ia.impact_id AS id, ia.impact_date AS impact_date, ia.title AS title, ia.category AS category, ia.severity AS severity, ia.basel_lens AS basel_lens, ia.rationale AS rationale, n.event_id AS source_event_id`, { id: entityId }),
      query(`MATCH (b:Borrower {borrower_id: $id})-[:HAS_SIGNAL]->(s:BorrowerSignal)
             OPTIONAL MATCH (s)-[:SIGNAL_FROM_NEWS]->(n:NewsEvent)
             RETURN s.signal_id AS id, s.signal_date AS date, s.action AS action, s.consequence AS consequence, s.impact_summary AS impact_summary, n.event_id AS source_event_id
             ORDER BY s.signal_date DESC`, { id: entityId }),
      query(`MATCH (a:SupervisoryAlert)-[:ALERT_ON_BORROWER]->(b:Borrower {borrower_id: $id})
             OPTIONAL MATCH (i:Institution)-[:HAS_ALERT]->(a)
             OPTIONAL MATCH (a)-[:ALERT_FROM_NEWS]->(n:NewsEvent)
             RETURN a.alert_id AS id, a.alert_date AS date, a.bank_name AS bank, a.borrower_name AS borrower, a.risk_score AS risk_score, a.consequence AS consequence, a.impact_summary AS impact_summary, a.status AS status, a.pillar3_reference AS pillar3_reference, n.event_id AS source_event_id, i.institution_id AS institution_id
             ORDER BY a.created_at DESC`, { id: entityId }),
      query(`MATCH (b:Borrower {borrower_id: $id})-[:HAS_ACTION_BORROWER]->(a:ArticleAction)-[:CREATES_RISK]->(:ArticleRiskSignal)-[:RESULTS_IN_IMPACT]->(ia:ImpactAssessment)
             RETURN a.action_id AS from_id, ia.impact_id AS to_id, 'RESULTS_IN_IMPACT' AS rel`, { id: entityId }),
      query(`MATCH (b:Borrower {borrower_id: $id})-[:HAS_SIGNAL]->(s:BorrowerSignal)-[:SIGNAL_FROM_NEWS]->(n:NewsEvent)
             RETURN n.event_id AS from_id, s.signal_id AS to_id, 'SIGNAL_FROM_NEWS' AS rel`, { id: entityId }),
      query(`MATCH (a:SupervisoryAlert)-[:ALERT_ON_BORROWER]->(b:Borrower {borrower_id: $id})
             OPTIONAL MATCH (a)-[:ALERT_FROM_NEWS]->(n:NewsEvent)
             RETURN n.event_id AS from_id, a.alert_id AS to_id, 'ALERT_FROM_NEWS' AS rel`, { id: entityId }),
    ]);

    const entity = borrowerRows[0] ? { id: entityId, label: borrowerRows[0].name, type: "borrower" } : { id: entityId, label: entityId, type: "borrower" };

    const chain = [
      ...events.map((e) => ({ from: e.id, to: entityId, relationship: "MENTIONS_BORROWER" })),
      ...impactEdges.filter((e) => e.from_id).map((e) => ({ from: e.from_id, to: e.to_id, relationship: e.rel })),
      ...signalNewsEdges.filter((e) => e.from_id).map((e) => ({ from: e.from_id, to: e.to_id, relationship: e.rel })),
      ...signals.map((s) => ({ from: entityId, to: s.id, relationship: "HAS_SIGNAL" })),
      ...alertEdges.filter((e) => e.from_id).map((e) => ({ from: e.from_id, to: e.to_id, relationship: e.rel })),
    ];

    return { entity, events, impacts, signals, alerts, chain };
  }

  if (prefix === "inst") {
    const [instRows, alerts, borrowerEvents, borrowerSignals] = await Promise.all([
      query(`MATCH (i:Institution {institution_id: $id}) RETURN i.institution_id AS id, i.name AS name, i.country AS country`, { id: entityId }),
      query(`MATCH (i:Institution {institution_id: $id})-[:HAS_ALERT]->(a:SupervisoryAlert)
             OPTIONAL MATCH (a)-[:ALERT_ON_BORROWER]->(b:Borrower)
             OPTIONAL MATCH (a)-[:ALERT_FROM_NEWS]->(n:NewsEvent)
             RETURN a.alert_id AS id, a.alert_date AS date, a.bank_name AS bank, a.borrower_name AS borrower, a.risk_score AS risk_score, a.consequence AS consequence, a.impact_summary AS impact_summary, a.status AS status, a.pillar3_reference AS pillar3_reference, n.event_id AS source_event_id, b.borrower_id AS borrower_id
             ORDER BY a.created_at DESC`, { id: entityId }),
      query(`MATCH (i:Institution {institution_id: $id})-[:EXPOSED_TO_BORROWER]->(b:Borrower)<-[:MENTIONS_BORROWER]-(n:NewsEvent)
             OPTIONAL MATCH (b)-[:HAS_ACTION_BORROWER]->(:ArticleAction)-[:CREATES_RISK]->(:ArticleRiskSignal)-[:RESULTS_IN_IMPACT]->(ia:ImpactAssessment)
             RETURN n.event_id AS id, n.title AS title, n.source AS source, n.date AS date, n.sentiment_score AS sentiment_score, b.borrower_name AS borrower_name, ia.impact_id AS impact_id, ia.category AS impact_category, ia.severity AS impact_severity
             ORDER BY n.date DESC`, { id: entityId }),
      query(`MATCH (i:Institution {institution_id: $id})-[:EXPOSED_TO_BORROWER]->(b:Borrower)-[:HAS_SIGNAL]->(s:BorrowerSignal)
             OPTIONAL MATCH (s)-[:SIGNAL_FROM_NEWS]->(n:NewsEvent)
             RETURN s.signal_id AS id, s.signal_date AS date, s.action AS action, s.consequence AS consequence, s.impact_summary AS impact_summary, b.borrower_name AS borrower_name, n.event_id AS source_event_id
             ORDER BY s.signal_date DESC`, { id: entityId }),
    ]);

    const entity = instRows[0] ? { id: entityId, label: instRows[0].name, type: "institution" } : { id: entityId, label: entityId, type: "institution" };

    // Deduplicate events by id
    const eventMap = new Map();
    for (const row of borrowerEvents) {
      if (!eventMap.has(row.id)) eventMap.set(row.id, { id: row.id, title: row.title, source: row.source, date: row.date, sentiment_score: row.sentiment_score, borrower_name: row.borrower_name });
    }
    const events = [...eventMap.values()];

    // Collect impacts from borrower events
    const impacts = borrowerEvents.filter((r) => r.impact_id).map((r) => ({ id: r.impact_id, category: r.impact_category, severity: r.impact_severity, source_event_id: r.id }));
    const uniqueImpacts = [...new Map(impacts.map((i) => [i.id, i])).values()];

    const chain = [
      ...events.map((e) => ({ from: e.id, to: entityId, relationship: "MENTIONS_BORROWER→EXPOSED_TO_BORROWER" })),
      ...alerts.map((a) => ({ from: entityId, to: a.id, relationship: "HAS_ALERT" })),
    ];

    return { entity, events, impacts: uniqueImpacts, signals: borrowerSignals, alerts, chain };
  }

  throw new Error(`Unsupported entity prefix for causation chain: ${prefix}. Expected 'borrower' or 'inst'.`);
}

/** Get a risk heatmap matrix: banks × sectors with exposure, risk weight, and signal counts. */
export async function getRiskHeatmap() {
  const [sectorExposures, signalCounts] = await Promise.all([
    query(
      `MATCH (i:Institution)-[es:EXPOSED_TO_SECTOR]->(s:Sector)
       RETURN i.name AS bank, i.institution_id AS bank_id, s.sector_name AS sector, s.sector_id AS sector_id,
              es.exposure_value AS exposure, es.risk_weight AS risk_weight`
    ),
    query(
      `MATCH (i:Institution)-[:EXPOSED_TO_BORROWER]->(b:Borrower)-[:BELONGS_TO_SECTOR]->(s:Sector)
       OPTIONAL MATCH (b)-[:HAS_SIGNAL]->(sig:BorrowerSignal)
       RETURN i.institution_id AS bank_id, s.sector_id AS sector_id,
              count(DISTINCT b) AS borrower_count, count(DISTINCT sig) AS signal_count`
    ),
  ]);

  const signalMap = new Map();
  for (const row of signalCounts) {
    signalMap.set(`${row.bank_id}::${row.sector_id}`, { borrower_count: row.borrower_count, signal_count: row.signal_count });
  }

  const banks = [...new Set(sectorExposures.map((r) => r.bank))].sort();
  const sectors = [...new Set(sectorExposures.map((r) => r.sector))].sort();

  const cells = sectorExposures.map((row) => {
    const extra = signalMap.get(`${row.bank_id}::${row.sector_id}`) || { borrower_count: 0, signal_count: 0 };
    return {
      bank: row.bank,
      sector: row.sector,
      exposure: row.exposure || 0,
      risk_weight: row.risk_weight || 1,
      borrower_count: extra.borrower_count,
      signal_count: extra.signal_count,
    };
  });

  return { banks, sectors, cells };
}

/** Get all related entities for a given node with typed relationship metadata. */
export async function getEntityRelated(entityId) {
  const prefix = entityId.split("-")[0];

  if (prefix === "inst") {
    const [instRows, borrowers, sectors, alerts, personnel, partners, subsidiaries] = await Promise.all([
      query(`MATCH (i:Institution {institution_id: $id}) RETURN i.institution_id AS id, i.name AS name, i.country AS country, i.dsib_status AS dsib_status`, { id: entityId }),
      query(`MATCH (i:Institution {institution_id: $id})-[e:EXPOSED_TO_BORROWER]->(b:Borrower)
             OPTIONAL MATCH (b)-[:HAS_SIGNAL]->(s:BorrowerSignal)
             RETURN b.borrower_id AS id, b.borrower_name AS name, b.sector_id AS sector_id, e.exposure_value AS exposure, e.facility_type AS facility, count(s) AS signal_count`, { id: entityId }),
      query(`MATCH (i:Institution {institution_id: $id})-[e:EXPOSED_TO_SECTOR]->(s:Sector)
             RETURN s.sector_id AS id, s.sector_name AS name, e.exposure_value AS exposure, e.risk_weight AS risk_weight`, { id: entityId }),
      query(`MATCH (i:Institution {institution_id: $id})-[:HAS_ALERT]->(a:SupervisoryAlert)
             RETURN a.alert_id AS id, a.alert_date AS date, a.borrower_name AS borrower, a.risk_score AS risk_score, a.status AS status
             ORDER BY a.created_at DESC LIMIT 20`, { id: entityId }),
      query(`MATCH (i:Institution {institution_id: $id})-[:HAS_PERSONNEL]->(p:Personnel) RETURN p.personnel_id AS id, p.name AS name, p.role AS role`, { id: entityId }),
      query(`MATCH (i:Institution {institution_id: $id})-[:HAS_PARTNER]->(p:Partner) RETURN p.partner_id AS id, p.name AS name, p.relationship AS relationship`, { id: entityId }),
      query(`MATCH (i:Institution {institution_id: $id})-[:HAS_SUBSIDIARY]->(s:Subsidiary) RETURN s.subsidiary_id AS id, s.name AS name, s.type AS type`, { id: entityId }),
    ]);

    const entity = instRows[0] || { id: entityId, name: entityId };
    return { entity: { ...entity, type: "institution" }, borrowers, sectors, alerts, personnel, partners, subsidiaries };
  }

  if (prefix === "borrower") {
    const [borrowerRows, banks, news, signals, sector] = await Promise.all([
      query(`MATCH (b:Borrower {borrower_id: $id}) RETURN b.borrower_id AS id, b.borrower_name AS name, b.sector_id AS sector_id, b.country AS country`, { id: entityId }),
      query(`MATCH (b:Borrower {borrower_id: $id})<-[e:EXPOSED_TO_BORROWER]-(i:Institution)
             RETURN i.institution_id AS id, i.name AS name, e.exposure_value AS exposure, e.facility_type AS facility`, { id: entityId }),
      query(`MATCH (n:NewsEvent)-[:MENTIONS_BORROWER]->(b:Borrower {borrower_id: $id})
             RETURN n.event_id AS id, n.title AS title, n.source AS source, n.date AS date, n.sentiment_score AS sentiment_score
             ORDER BY n.date DESC LIMIT 20`, { id: entityId }),
      query(`MATCH (b:Borrower {borrower_id: $id})-[:HAS_SIGNAL]->(s:BorrowerSignal)
             RETURN s.signal_id AS id, s.signal_date AS date, s.action AS action, s.consequence AS consequence
             ORDER BY s.signal_date DESC LIMIT 20`, { id: entityId }),
      query(`MATCH (b:Borrower {borrower_id: $id})-[:BELONGS_TO_SECTOR]->(s:Sector) RETURN s.sector_id AS id, s.sector_name AS name`, { id: entityId }),
    ]);

    const entity = borrowerRows[0] || { id: entityId, name: entityId };
    return { entity: { ...entity, type: "borrower" }, banks, news, signals, sector: sector[0] || null };
  }

  if (prefix === "sector") {
    const [sectorRows, banks, borrowers] = await Promise.all([
      query(`MATCH (s:Sector {sector_id: $id}) RETURN s.sector_id AS id, s.sector_name AS name`, { id: entityId }),
      query(`MATCH (s:Sector {sector_id: $id})<-[e:EXPOSED_TO_SECTOR]-(i:Institution)
             RETURN i.institution_id AS id, i.name AS name, e.exposure_value AS exposure, e.risk_weight AS risk_weight`, { id: entityId }),
      query(`MATCH (b:Borrower)-[:BELONGS_TO_SECTOR]->(s:Sector {sector_id: $id})
             OPTIONAL MATCH (i:Institution)-[e:EXPOSED_TO_BORROWER]->(b)
             RETURN b.borrower_id AS id, b.borrower_name AS name, i.name AS bank, e.exposure_value AS exposure`, { id: entityId }),
    ]);

    const entity = sectorRows[0] || { id: entityId, name: entityId };
    return { entity: { ...entity, type: "sector" }, banks, borrowers };
  }

  throw new Error(`Unsupported entity prefix: ${prefix}. Expected 'inst', 'borrower', or 'sector'.`);
}

/**
 * Persist named persons and companies extracted from a news article.
 * Creates ArticlePerson / ArticleCompany nodes and links them to the NewsEvent.
 *
 * @param {string} eventId
 * @param {Array<{name, role, context}>} persons
 * @param {Array<{name, role, context}>} companies
 */
export async function recordArticleEntities(eventId, persons = [], companies = []) {
  for (const person of persons) {
    if (!person.name) continue;
    const personId = buildArticlePersonId(eventId, person.name);
    await query(
      `MERGE (p:ArticlePerson {person_id: $personId})
       SET p.name = $name, p.role = $role, p.context = $context`,
      { personId, name: person.name, role: person.role || "Unknown", context: person.context || "" }
    );
    await query(
      `MATCH (n:NewsEvent {event_id: $eventId}), (p:ArticlePerson {person_id: $personId})
       MERGE (n)-[:MENTIONS_PERSON]->(p)`,
      { eventId, personId }
    );
  }

  for (const company of companies) {
    if (!company.name) continue;
    const companyId = buildArticleCompanyId(eventId, company.name);
    await query(
      `MERGE (c:ArticleCompany {company_id: $companyId})
       SET c.name = $name, c.role = $role, c.context = $context`,
      { companyId, name: company.name, role: company.role || "Unknown", context: company.context || "" }
    );
    await query(
      `MATCH (n:NewsEvent {event_id: $eventId}), (c:ArticleCompany {company_id: $companyId})
       MERGE (n)-[:MENTIONS_COMPANY]->(c)`,
      { eventId, companyId }
    );
  }
}

/** Return full detail for a single news event including related entities, impacts, signals, and alerts. */
export async function getNewsEventDetail(eventId) {
  const [eventRows, borrowers, impactRows, impactPersonRows, impactCompanyRows, actionRows, actionBorrowerRows, actionPersonRows, actionCompanyRows, riskRows, consequenceRows, signals, articleRiskSignals, alerts, persons, companies] = await Promise.all([
    query(
      `MATCH (n:NewsEvent {event_id: $id})
       RETURN n.event_id AS id, n.title AS title, n.source AS source,
              n.date AS date, n.sentiment_score AS sentiment_score, n.url AS url`,
      { id: eventId }
    ),
    query(
      `MATCH (n:NewsEvent {event_id: $id})-[:MENTIONS_BORROWER]->(b:Borrower)
       OPTIONAL MATCH (i:Institution)-[:EXPOSED_TO_BORROWER]->(b)
       RETURN b.borrower_id AS id, b.borrower_name AS name, b.sector_id AS sector_id,
              i.institution_id AS institution_id, i.name AS institution_name`,
      { id: eventId }
    ),
    query(
      `MATCH (ia:ImpactAssessment {source_event_id: $id})
       OPTIONAL MATCH (ia)-[:IMPACTS_BORROWER]->(b:Borrower)
       RETURN ia.impact_id AS id, ia.title AS title, ia.category AS category,
              ia.impact_date AS impact_date, ia.severity AS severity, ia.basel_lens AS basel_lens, ia.rationale AS rationale,
              ia.trigger_text AS trigger_text, ia.trigger_entity AS trigger_entity,
              b.borrower_id AS borrower_id, b.borrower_name AS borrower_name`,
      { id: eventId }
    ),
    query(
      `MATCH (ia:ImpactAssessment {source_event_id: $id})-[:IMPACTS_PERSON]->(p:ArticlePerson)
       RETURN ia.impact_id AS impact_id, p.person_id AS person_id, p.name AS name, p.role AS role, p.context AS context`,
      { id: eventId }
    ),
    query(
      `MATCH (ia:ImpactAssessment {source_event_id: $id})-[:IMPACTS_COMPANY]->(c:ArticleCompany)
       RETURN ia.impact_id AS impact_id, c.company_id AS company_id, c.name AS name, c.role AS role, c.context AS context`,
      { id: eventId }
    ),
    query(
      `MATCH (a:ArticleAction {source_event_id: $id})
       RETURN a.action_id AS id, a.action_date AS date, a.entity_type AS entity_type,
              a.entity_name AS entity_name, a.summary AS summary, a.date_reference AS date_reference, a.trigger_text AS trigger_text`,
      { id: eventId }
    ),
    query(
      `MATCH (b:Borrower)-[:HAS_ACTION_BORROWER]->(a:ArticleAction {source_event_id: $id})
       RETURN a.action_id AS action_id, b.borrower_id AS borrower_id, b.borrower_name AS borrower_name`,
      { id: eventId }
    ),
    query(
      `MATCH (p:ArticlePerson)-[:HAS_ACTION_PERSON]->(a:ArticleAction {source_event_id: $id})
       RETURN a.action_id AS action_id, p.person_id AS person_id, p.name AS name, p.role AS role, p.context AS context`,
      { id: eventId }
    ),
    query(
      `MATCH (c:ArticleCompany)-[:HAS_ACTION_COMPANY]->(a:ArticleAction {source_event_id: $id})
       RETURN a.action_id AS action_id, c.company_id AS company_id, c.name AS name, c.role AS role, c.context AS context`,
      { id: eventId }
    ),
    query(
      `MATCH (s:ArticleRiskSignal {source_event_id: $id})
       RETURN s.signal_id AS id, s.signal_date AS date, s.entity_type AS entity_type,
              s.entity_name AS entity_name, s.category AS category, s.severity AS severity,
              s.rationale AS rationale, s.trigger_text AS trigger_text`,
      { id: eventId }
    ),
    query(
      `MATCH (c:ArticleConsequence {source_event_id: $id})
       RETURN c.consequence_id AS id, c.consequence_date AS date, c.summary AS summary, c.severity AS severity, c.category AS category`,
      { id: eventId }
    ),
    query(
      `MATCH (s:BorrowerSignal)-[:SIGNAL_FROM_NEWS]->(n:NewsEvent {event_id: $id})
       OPTIONAL MATCH (b:Borrower)-[:HAS_SIGNAL]->(s)
       RETURN s.signal_id AS id, s.signal_date AS date, s.action AS action,
              s.consequence AS consequence, s.impact_summary AS impact_summary,
              b.borrower_id AS borrower_id, b.borrower_name AS borrower_name`,
      { id: eventId }
    ),
    query(
      `MATCH (s:ArticleRiskSignal {source_event_id: $id})
       OPTIONAL MATCH (b:Borrower)-[:HAS_RISK_SIGNAL_BORROWER]->(s)
       OPTIONAL MATCH (p:ArticlePerson)-[:HAS_RISK_SIGNAL_PERSON]->(s)
       OPTIONAL MATCH (c:ArticleCompany)-[:HAS_RISK_SIGNAL_COMPANY]->(s)
       OPTIONAL MATCH (s)-[:RESULTS_IN_IMPACT]->(ia:ImpactAssessment)
       RETURN s.signal_id AS id, s.signal_date AS date, s.entity_type AS entity_type,
              s.entity_name AS entity_name, s.category AS category, s.severity AS severity,
              s.rationale AS rationale, s.trigger_text AS trigger_text,
              b.borrower_id AS borrower_id, b.borrower_name AS borrower_name,
              p.person_id AS person_id, p.name AS person_name,
              c.company_id AS company_id, c.name AS company_name,
              ia.impact_id AS impact_id`,
      { id: eventId }
    ),
    query(
      `MATCH (a:SupervisoryAlert)-[:ALERT_FROM_NEWS]->(n:NewsEvent {event_id: $id})
       OPTIONAL MATCH (a)-[:ALERT_ON_BORROWER]->(b:Borrower)
       RETURN a.alert_id AS id, a.alert_date AS date, a.bank_name AS bank,
              a.borrower_name AS borrower, a.risk_score AS risk_score,
              a.consequence AS consequence, a.impact_summary AS impact_summary,
              a.status AS status, b.borrower_id AS borrower_id`,
      { id: eventId }
    ),
    query(
      `MATCH (n:NewsEvent {event_id: $id})-[:MENTIONS_PERSON]->(p:ArticlePerson)
       RETURN p.person_id AS id, p.name AS name, p.role AS role, p.context AS context`,
      { id: eventId }
    ),
    query(
      `MATCH (n:NewsEvent {event_id: $id})-[:MENTIONS_COMPANY]->(c:ArticleCompany)
       RETURN c.company_id AS id, c.name AS name, c.role AS role, c.context AS context`,
      { id: eventId }
    ),
  ]);

  if (!eventRows.length) return null;
  return {
    event: eventRows[0],
    borrowers,
    impacts: aggregateImpactDetails(impactRows, impactPersonRows, impactCompanyRows),
    actions: aggregateActionDetails(actionRows, actionBorrowerRows, actionPersonRows, actionCompanyRows),
    risks: dedupeById(riskRows),
    consequences: dedupeById(consequenceRows),
    signals,
    articleRiskSignals,
    alerts,
    persons,
    companies,
  };
}

/**
 * Delete all news-derived data from the graph:
 * NewsEvent, ImpactAssessment, BorrowerSignal (with SIGNAL_FROM_NEWS),
 * SupervisoryAlert (with ALERT_FROM_NEWS), NewsMemoryPointer, ArticlePerson, ArticleCompany,
 * ArticleAction, ArticleRiskSignal, ArticleConsequence.
 * Borrower and Institution nodes are preserved.
 */
export async function deleteAllNewsData() {
  // Delete in dependency order — edges are removed automatically when nodes are deleted in KuzuDB
  await query(`MATCH (p:ArticlePerson) DETACH DELETE p`);
  await query(`MATCH (c:ArticleCompany) DETACH DELETE c`);
  await query(`MATCH (p:NewsMemoryPointer) DETACH DELETE p`);
  await query(`MATCH (s:BorrowerSignal) DETACH DELETE s`);
  await query(`MATCH (a:SupervisoryAlert) DETACH DELETE a`);
  await query(`MATCH (c:ArticleConsequence) DETACH DELETE c`);
  await query(`MATCH (s:ArticleRiskSignal) DETACH DELETE s`);
  await query(`MATCH (a:ArticleAction) DETACH DELETE a`);
  await query(`MATCH (i:ImpactAssessment) DETACH DELETE i`);
  await query(`MATCH (n:NewsEvent) DETACH DELETE n`);
}

/** Record a borrower signal tied to a news event and institution context. */
export async function recordBorrowerSignal({
  signalId,
  signalDate,
  action,
  consequence,
  impactSummary,
  borrowerName,
  eventId,
}) {
  await query(
    `MERGE (s:BorrowerSignal {signal_id: $signalId})
     SET s.signal_date = $signalDate,
         s.action = $action,
         s.consequence = $consequence,
         s.impact_summary = $impactSummary,
         s.created_at = $createdAt`,
    {
      signalId,
      signalDate,
      action,
      consequence,
      impactSummary,
      createdAt: new Date().toISOString(),
    }
  );

  await query(
    `MATCH (b:Borrower {borrower_name: $borrowerName}),
           (s:BorrowerSignal {signal_id: $signalId})
     MERGE (b)-[:HAS_SIGNAL]->(s)`,
    { borrowerName, signalId }
  );

  if (eventId) {
    await query(
      `MATCH (s:BorrowerSignal {signal_id: $signalId}),
             (n:NewsEvent {event_id: $eventId})
       MERGE (s)-[:SIGNAL_FROM_NEWS]->(n)`,
      { signalId, eventId }
    );
  }

}

/** Record a supervisory alert and connect it to institution, borrower, and news. */
export async function recordSupervisoryAlert({
  alertId,
  alertDate,
  bankName,
  borrowerName,
  action,
  consequence,
  impactSummary,
  riskScore,
  newsTitle,
  newsSource,
  pillar3Reference,
  eventId,
}) {
  await query(
    `MERGE (a:SupervisoryAlert {alert_id: $alertId})
     SET a.alert_date = $alertDate,
         a.bank_name = $bankName,
         a.borrower_name = $borrowerName,
         a.action = $action,
         a.consequence = $consequence,
         a.impact_summary = $impactSummary,
         a.risk_score = $riskScore,
         a.news_title = $newsTitle,
         a.news_source = $newsSource,
         a.pillar3_reference = $pillar3Reference,
         a.status = "open",
         a.created_at = $createdAt`,
    {
      alertId,
      alertDate,
      bankName,
      borrowerName,
      action,
      consequence,
      impactSummary,
      riskScore,
      newsTitle,
      newsSource,
      pillar3Reference,
      createdAt: new Date().toISOString(),
    }
  );

  await query(
    `MATCH (i:Institution {name: $bankName}),
           (a:SupervisoryAlert {alert_id: $alertId})
     MERGE (i)-[:HAS_ALERT]->(a)`,
    { bankName, alertId }
  );

  await query(
    `MATCH (a:SupervisoryAlert {alert_id: $alertId}),
           (b:Borrower {borrower_name: $borrowerName})
     MERGE (a)-[:ALERT_ON_BORROWER]->(b)`,
    { alertId, borrowerName }
  );

  if (eventId) {
    await query(
      `MATCH (a:SupervisoryAlert {alert_id: $alertId}),
             (n:NewsEvent {event_id: $eventId})
       MERGE (a)-[:ALERT_FROM_NEWS]->(n)`,
      { alertId, eventId }
    );
  }
}
