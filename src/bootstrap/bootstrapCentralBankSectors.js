import { bootstrapBank } from "./bootstrapBank.js";
import { buildCentralBankBootstrapPayload } from "./centralBankCommonInterestSectors.js";
import { closeGraph } from "../graph/graphClient.js";

async function run() {
  const payload = buildCentralBankBootstrapPayload();
  await bootstrapBank(payload);
  await closeGraph();
  console.log(`[bootstrap] Central bank sectors loaded for "${payload.bank_name}".`);
}

run().catch(async (error) => {
  console.error("[bootstrap] Failed to load central bank sectors:", error);
  await closeGraph();
  process.exit(1);
});
