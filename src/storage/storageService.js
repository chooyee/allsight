import { vaultProjectionService } from "./vaultProjectionService.js";
import {
  getBankBorrowersWithSignals,
  getBankSupervisoryAlerts,
  listInstitutions,
  recordBorrowerSignal,
  recordSupervisoryAlert,
} from "../graph/graphQueries.js";
import { slugify, STORAGE } from "../utils/config.js";

/**
 * Storage service facade.
 * Phase 3: risk-state writes/reads are graph-first.
 * Vault projection is optional via ENABLE_VAULT_RISK_PROJECTION.
 */
export const storageService = {
  // Bootstrap projection methods
  projectBootstrapSector(bankName, sector) {
    return vaultProjectionService.writeSectorSummary(bankName, sector);
  },
  projectBootstrapBorrower(bankName, borrower) {
    return vaultProjectionService.writeBorrowerDossier(bankName, borrower);
  },
  projectBootstrapSnapshot(bankName, pillar3Data) {
    return vaultProjectionService.writePillar3Snapshot(bankName, pillar3Data);
  },

  // Risk projection methods
  async projectBorrowerNewsSignal(bankName, borrowerName, signal) {
    const signalId = `signal-${slugify(bankName)}-${slugify(borrowerName)}-${Date.now()}`;

    await recordBorrowerSignal({
      signalId,
      signalDate: signal.date,
      action: "news_signal_appended",
      consequence: "borrower_timeline_updated",
      impactSummary: signal.summary,
      borrowerName,
      eventId: signal.event_id || null,
    });

    if (STORAGE.enableVaultRiskProjection) {
      return vaultProjectionService.appendNewsSignal(bankName, borrowerName, signal);
    }
    return `graph://BorrowerSignal/${signalId}`;
  },
  async projectRiskAlert(alert, context = {}) {
    const datePart = new Date().toISOString().slice(0, 10);
    const alertId = `alert-${slugify(alert.bank)}-${slugify(alert.borrower)}-${Date.now()}`;

    await recordSupervisoryAlert({
      alertId,
      alertDate: datePart,
      bankName: alert.bank,
      borrowerName: alert.borrower,
      action: "alert_created",
      consequence: "supervisor_review_required",
      impactSummary: alert.summary || "Risk threshold exceeded.",
      riskScore: alert.risk_score,
      newsTitle: alert.news_title,
      newsSource: alert.news_source,
      pillar3Reference: alert.pillar3_reference,
      eventId: context.eventId || null,
    });

    if (STORAGE.enableVaultRiskProjection) {
      return vaultProjectionService.writeRiskAlert(alert);
    }
    return `graph://SupervisoryAlert/${alertId}`;
  },

  // Dashboard projection reads
  async listProjectedBanks() {
    const institutions = await listInstitutions();
    if (institutions.length > 0) {
      return institutions.map((i) => slugify(i.name));
    }
    return vaultProjectionService.listBanks();
  },
  async listProjectedAlerts(bankName) {
    const rows = await getBankSupervisoryAlerts(bankName);
    if (rows.length > 0) {
      return rows.map((row) => ({
        filename: `${row.date || "unknown"}-${slugify(row.borrower || "borrower")}.md`,
        meta: {
          bank: row.bank,
          borrower: row.borrower,
          risk_score: row.risk_score,
          date: row.date,
          news_source: row.news_source,
          news_title: row.news_title,
          pillar3_reference: row.pillar3_reference,
          status: row.status,
          consequence: row.consequence,
        },
        body: row.impact_summary || "",
        source: "graph",
      }));
    }
    return vaultProjectionService.listAlerts(bankName);
  },
  async listProjectedBorrowerDossiers(bankName) {
    const rows = await getBankBorrowersWithSignals(bankName);
    if (rows.length > 0) {
      return rows.map((row) => ({
        filename: `${slugify(row.borrower || row.id)}.md`,
        meta: {
          bank_name: bankName,
          borrower_name: row.borrower,
          exposure_value: row.exposure,
          sector: row.sector,
          signal_count: Number(row.signal_count || 0),
        },
        body: "",
        source: "graph",
      }));
    }
    return vaultProjectionService.listBorrowerDossiers(bankName);
  },
};
