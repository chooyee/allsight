import {
  writePillar3Snapshot,
  writeBorrowerDossier,
  writeSectorSummary,
  writeRiskAlert,
  appendNewsSignal,
} from "../vault/vaultWriter.js";
import {
  listAlerts,
  listBanks,
  listBorrowerDossiers,
} from "../vault/vaultReader.js";

/**
 * Vault projection adapter.
 * Phase 1 keeps current behavior by delegating all projection reads/writes
 * to the existing vault reader/writer modules.
 */
export const vaultProjectionService = {
  writePillar3Snapshot,
  writeBorrowerDossier,
  writeSectorSummary,
  writeRiskAlert,
  appendNewsSignal,
  listAlerts,
  listBanks,
  listBorrowerDossiers,
};

