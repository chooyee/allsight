import { RISK } from "../utils/config.js";
import { getSectorRiskWeight, getExposureDetails } from "../graph/graphQueries.js";
import { storageService } from "../storage/storageService.js";

function buildContextAwareSummary(article, exposed, score, borrowerContext, investigationBrief) {
  const base = `Negative news detected: "${article.title}". Exposure: RM${(exposed.exposure / 1e6).toFixed(0)}M. Sector: ${borrowerContext?.sector_name || "Unknown"}. Risk score: ${score.toFixed(4)}.`;
  const overlapCount = borrowerContext?.overlaps?.length || 0;
  const priorAlertCount = borrowerContext?.priorAlerts?.length || 0;
  const similarNewsCount = borrowerContext?.recentNews?.length || 0;
  const investigationSummary = investigationBrief?.summary ? ` Investigation context: ${investigationBrief.summary}` : "";

  return `${base} Prior linked news: ${similarNewsCount}. Prior alerts: ${priorAlertCount}. Cross-bank overlaps: ${overlapCount}.${investigationSummary}`;
}

/**
 * Compute risk score for a bank-borrower pair given a news event.
 *
 * Formula: risk_score = |sentiment| × (exposure / max_exposure) × sector_risk_weight
 *
 * @param {object} params
 * @param {string} params.bank - Bank name
 * @param {string} params.borrower - Borrower name
 * @param {string} params.sectorName - Sector name
 * @param {number} params.sentimentScore - News sentiment (-1 to 1, negative = bad)
 * @returns {number} Normalized risk score (0 to 1)
 */
export async function computeRiskScore({ bank, borrower, sectorName, sentimentScore }) {
  const exposure = await getExposureDetails(bank, borrower);
  const sectorData = await getSectorRiskWeight(bank, sectorName);

  if (!exposure) {
    console.log(`[risk] No exposure found: ${bank} → ${borrower}`);
    return 0;
  }

  const exposureValue = exposure.exposure;
  const riskWeight = sectorData?.risk_weight ?? RISK.defaultSectorWeight;

  // Normalize exposure to 0-1 range (assuming max single exposure of RM1B)
  const maxExposure = 1_000_000_000;
  const normalizedExposure = Math.min(exposureValue / maxExposure, 1);

  const score = Math.abs(sentimentScore) * normalizedExposure * riskWeight;
  return Math.min(score, 1);
}

/**
 * Evaluate risk for all exposed banks from a news ingestion result.
 * Generates alerts for any score exceeding the threshold.
 *
 * @param {object} ingestionResult - Output from ingestNews()
 * @param {object} article - Original news article
 * @returns {Array<object>} Generated alerts
 */
export async function evaluateRisk(ingestionResult, article, investigation = null) {
  const { exposedBanks, sentimentScore } = ingestionResult;
  const alerts = [];

  for (const exposed of exposedBanks) {
    // Resolve sector name from sector_id (strip prefix)
    const sectorName = exposed.sector_id.replace(/^sector-/, "").replace(/-/g, " ");
    // Capitalize first letter of each word
    const sectorDisplay = sectorName.replace(/\b\w/g, (c) => c.toUpperCase());

    const score = await computeRiskScore({
      bank: exposed.bank,
      borrower: exposed.borrower,
      sectorName: sectorDisplay,
      sentimentScore,
    });

    console.log(
      `[risk] ${exposed.bank} → ${exposed.borrower}: score=${score.toFixed(4)} (threshold=${RISK.alertThreshold})`
    );

    const borrowerContext = investigation?.retrieval?.borrowers?.find(
      (item) => item.borrower === exposed.borrower
    );

    // Append news signal to borrower dossier regardless of threshold
    await storageService.projectBorrowerNewsSignal(exposed.bank, exposed.borrower, {
      date: article.date,
      summary: `${article.title} (${article.source})`,
      event_id: ingestionResult.eventId,
    });

    if (score >= RISK.alertThreshold) {
      const alert = {
        bank: exposed.bank,
        borrower: exposed.borrower,
        news_source: article.source,
        news_title: article.title,
        pillar3_reference: exposed.reference,
        risk_score: score,
        summary: buildContextAwareSummary(article, exposed, score, borrowerContext, investigation?.brief),
        context_lines: [
          `Similar prior news: ${investigation?.retrieval?.similarNews?.length || 0}`,
          `Borrower prior alerts: ${borrowerContext?.priorAlerts?.length || 0}`,
          `Cross-bank overlap links: ${borrowerContext?.overlaps?.length || 0}`,
        ],
        recommended_actions: investigation?.brief?.recommendedActions || [],
      };

      const alertPath = await storageService.projectRiskAlert(alert, {
        eventId: ingestionResult.eventId,
      });
      console.log(`[risk] ALERT generated: ${alertPath}`);
      alerts.push({ ...alert, path: alertPath });
    }
  }

  return alerts;
}
