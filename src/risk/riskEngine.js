import {
  ensureTimeNodes,
  linkRiskToEntity,
  linkRiskToEvent,
  linkRiskToMonth,
  upsertRiskSignal,
} from "../graph/graphClient.js";
import { getRiskTrends } from "../graph/graphQueries.js";
import { RISK, slugify } from "../utils/config.js";

const EVENT_RULES = {
  capital_status: { riskType: "capital_pressure", weight: 0.82 },
  asset_quality: { riskType: "credit_risk", weight: 0.78 },
  credit_growth: { riskType: "concentration_risk", weight: 0.62 },
  regulatory_action: { riskType: "compliance_pressure", weight: 0.86 },
  m_and_a: { riskType: "integration_risk", weight: 0.45 },
  rating_change: { riskType: "market_signal", weight: 0.72 },
  management_change: { riskType: "governance_risk", weight: 0.48 },
  partnership_update: { riskType: "counterparty_risk", weight: 0.36 },
  personnel_update: { riskType: "governance_risk", weight: 0.42 },
  subsidiary_update: { riskType: "operational_risk", weight: 0.36 },
  market_signal: { riskType: "market_signal", weight: 0.58 },
  other: { riskType: "systemic_risk", weight: 0.3 },
};

function clamp(value, min = 0, max = 1) {
  return Math.min(Math.max(value, min), max);
}

function normalizeSentiment(value) {
  return Number.isFinite(Number(value)) ? Number(value) : RISK.defaultSentiment;
}

function inferDirection(event, sentimentScore) {
  const text = `${event?.summary || ""} ${JSON.stringify(event?.metrics || {})}`.toLowerCase();
  if (sentimentScore <= -0.05) return "negative";
  if (/(pressure|downgrade|weak|stress|decline|loss|default|breach|probe|fine|fall)/.test(text)) return "negative";
  if (/(upgrade|improve|recovery|buffer|stabilize|growth|capital raise)/.test(text)) return "positive";
  return "neutral";
}

function extractMetricMagnitude(metrics = {}) {
  const values = Object.values(metrics)
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));

  if (!values.length) return 0;

  const normalized = values.map((value) => {
    const absValue = Math.abs(value);
    if (absValue >= 1_000_000_000) return 1;
    if (absValue >= 100_000_000) return 0.9;
    if (absValue >= 10_000_000) return 0.75;
    if (absValue >= 1_000_000) return 0.6;
    if (absValue >= 1000) return 0.4;
    if (absValue >= 100) return 0.28;
    if (absValue >= 10) return 0.18;
    return 0.08;
  });

  return Math.max(...normalized);
}

function exposureFactor(exposureValue) {
  const amount = Number(exposureValue || 0);
  if (!Number.isFinite(amount) || amount <= 0) return 0.45;
  return 0.45 + clamp(amount / 750_000_000, 0, 0.55);
}

function severityFromScore(score) {
  if (score >= 0.72) return "high";
  if (score >= 0.42) return "medium";
  return "low";
}

function summarizeMetrics(metrics = {}) {
  const entries = Object.entries(metrics)
    .filter(([, value]) => Number.isFinite(Number(value)))
    .slice(0, 3)
    .map(([key, value]) => `${key}=${Number(value)}`);
  return entries.length ? entries.join(", ") : "no quantitative metrics extracted";
}

function recommendedActionsFor(riskType, severity) {
  const defaults = [
    "Review linked articles and exposed counterparties for corroborating evidence.",
    "Monitor month-over-month trend changes before escalating.",
  ];

  const actionsByType = {
    capital_pressure: [
      "Review capital buffer trajectory and supervisory capital ratios.",
      "Check whether related entities imply contagion into the bank's capital position.",
    ],
    credit_risk: [
      "Reassess borrower quality and sector concentration around the named entities.",
      "Compare current article signals against prior adverse news for the same counterparty.",
    ],
    concentration_risk: [
      "Compare exposure growth against concentration limits and watchlist thresholds.",
      "Inspect whether multiple banks are tied to the same stressed entity or sector.",
    ],
    compliance_pressure: [
      "Escalate regulatory developments to supervisory review.",
      "Verify whether the event creates immediate remediation or disclosure obligations.",
    ],
    governance_risk: [
      "Assess whether the management change alters control effectiveness or strategy execution.",
      "Check for repeated governance-linked signals over the last two reporting periods.",
    ],
    market_signal: [
      "Track whether market sentiment deterioration is spreading across related entities.",
      "Compare current market signal with prior rating or funding events.",
    ],
  };

  const selected = actionsByType[riskType] || defaults;
  return severity === "high" ? [...selected, "Escalate for supervisory review if corroborated by additional evidence."] : selected;
}

function buildSignalId(eventId, entityId, riskType) {
  return `risk-${slugify(`${eventId}-${entityId}-${riskType}`)}`;
}

function buildAlertSummary({ article, event, signal, subject, exposure, trend }) {
  const exposureText = Number(exposure || 0) > 0 ? ` Exposure: RM${(Number(exposure) / 1e6).toFixed(0)}M.` : "";
  const trendText = trend?.delta > 0
    ? ` Trend accelerated versus prior month by ${trend.delta} signal(s).`
    : "";

  return `${subject.name} registered ${signal.type} (${signal.severity}) from "${article.title}". Event: ${event.summary}.${exposureText}${trendText}`;
}

export async function computeRiskScore({ event, sentimentScore, exposure = 0, subjectRole = "company" }) {
  const rule = EVENT_RULES[event?.type] || EVENT_RULES.other;
  const direction = inferDirection(event, sentimentScore);
  const sentimentFactor = direction === "negative"
    ? Math.max(Math.abs(sentimentScore), 0.35)
    : direction === "neutral"
      ? 0.28
      : Math.max(Math.abs(sentimentScore), 0.08);
  const metricFactor = 0.5 + extractMetricMagnitude(event?.metrics || {});
  const scopeFactor = subjectRole === "bank" ? 1 : 0.82;
  const score = rule.weight * sentimentFactor * metricFactor * exposureFactor(exposure) * scopeFactor;
  return clamp(score);
}

async function persistSignal({ signalId, riskType, severity, direction, entityId, eventId, time, rationale }) {
  await upsertRiskSignal({
    id: signalId,
    type: riskType,
    severity,
    direction,
    entityId,
    eventId,
    time,
    rationale,
  });
  await linkRiskToEntity(signalId, entityId);
  await linkRiskToEvent(eventId, signalId);

  const timeNodes = await ensureTimeNodes(time);
  if (timeNodes?.monthId) {
    await linkRiskToMonth(signalId, timeNodes.monthId);
  }

  return timeNodes?.monthId || "";
}

async function resolveTrend(entityId, riskType) {
  const trends = await getRiskTrends(entityId, riskType);
  if (!trends.length) return null;
  const current = trends.at(-1);
  const previous = trends.at(-2);
  return {
    current: current?.count || 0,
    previous: previous?.count || 0,
    delta: (current?.count || 0) - (previous?.count || 0),
  };
}

function makeBankSubjects(event, ingestionResult) {
  const participants = new Set([event.actor, ...(event.related_entity_ids || [])].filter(Boolean));
  const exposures = Array.isArray(ingestionResult.exposedBanks) ? ingestionResult.exposedBanks : [];

  return exposures
    .filter((item) => !participants.size || participants.has(`org-${slugify(item.borrower)}`) || item.borrower === event.actor_name)
    .map((item) => ({
      id: `org-${slugify(item.bank)}`,
      name: item.bank,
      role: "bank",
      exposure: Number(item.exposure || 0),
      borrower: item.borrower,
      reference: item.reference || "",
      sectorId: item.sector_id || "",
    }));
}

function makeEntitySubjects(event, entities = []) {
  const ids = new Set([event.actor, ...(event.related_entity_ids || [])].filter(Boolean));
  return entities
    .filter((entity) => ids.has(entity.id))
    .filter((entity) => entity.role !== "regulator")
    .map((entity) => ({
      id: entity.id,
      name: entity.name,
      role: entity.role || entity.type || "company",
      exposure: Number(event.metrics?.exposure_value || 0),
      borrower: entity.role === "bank" ? "" : entity.name,
      reference: "",
      sectorId: entity.sector ? `sector-${slugify(entity.sector)}` : "",
    }));
}

export async function evaluateRisk(ingestionResult, article, investigation = null) {
  const alerts = [];
  const events = Array.isArray(ingestionResult?.events) ? ingestionResult.events : [];
  const entities = Array.isArray(ingestionResult?.entities) ? ingestionResult.entities : [];
  const sentimentScore = normalizeSentiment(ingestionResult?.sentimentScore);

  for (const event of events) {
    const rule = EVENT_RULES[event.type] || EVENT_RULES.other;
    const direction = inferDirection(event, sentimentScore);
    const bankSubjects = makeBankSubjects(event, ingestionResult);
    const entitySubjects = makeEntitySubjects(event, entities).filter(
      (subject) => !bankSubjects.some((bank) => bank.id === subject.id)
    );
    const subjects = [...bankSubjects, ...entitySubjects];

    if (!subjects.length && direction === "positive") {
      continue;
    }

    for (const subject of subjects.length ? subjects : [{
      id: event.actor,
      name: entities.find((entity) => entity.id === event.actor)?.name || event.actor_name || event.summary,
      role: entities.find((entity) => entity.id === event.actor)?.role || "company",
      exposure: Number(event.metrics?.exposure_value || 0),
      borrower: "",
      reference: "",
      sectorId: "",
    }]) {
      if (!subject.id) continue;

      const score = await computeRiskScore({
        event,
        sentimentScore,
        exposure: subject.exposure,
        subjectRole: subject.role,
      });

      if (direction === "positive" && score < 0.3) {
        continue;
      }

      const severity = severityFromScore(score);
      const signalId = buildSignalId(event.id, subject.id, rule.riskType);
      const rationale = [
        event.summary,
        `metrics=${summarizeMetrics(event.metrics)}`,
        `sentiment=${sentimentScore.toFixed(2)}`,
        subject.exposure ? `exposure=${subject.exposure}` : "",
        subject.reference ? `reference=${subject.reference}` : "",
        investigation?.brief?.summary ? `investigation=${investigation.brief.summary}` : "",
      ].filter(Boolean).join(" | ");

      const monthId = await persistSignal({
        signalId,
        riskType: rule.riskType,
        severity,
        direction,
        entityId: subject.id,
        eventId: event.id,
        time: event.time || article.date?.slice(0, 7) || "",
        rationale,
      });

      console.log(`[risk] ${subject.name}: ${rule.riskType} ${severity} score=${score.toFixed(4)} month=${monthId || "n/a"}`);

      if (subject.role !== "bank") {
        continue;
      }

      const trend = await resolveTrend(subject.id, rule.riskType);
      if (severity === "low" && score < RISK.alertThreshold) {
        continue;
      }

      const alert = {
        bank: subject.name,
        borrower: subject.borrower || "",
        news_source: article.source,
        news_title: article.title,
        pillar3_reference: subject.reference,
        risk_score: score,
        severity,
        type: rule.riskType,
        summary: buildAlertSummary({
          article,
          event,
          signal: { type: rule.riskType, severity },
          subject,
          exposure: subject.exposure,
          trend,
        }),
        context_lines: [
          `Event type: ${event.type}`,
          `Direction: ${direction}`,
          `Metrics: ${summarizeMetrics(event.metrics)}`,
          `Trend delta: ${trend?.delta || 0}`,
        ],
        recommended_actions: recommendedActionsFor(rule.riskType, severity),
      };

      alerts.push(alert);
    }
  }

  return alerts.sort((left, right) => Number(right.risk_score || 0) - Number(left.risk_score || 0));
}
