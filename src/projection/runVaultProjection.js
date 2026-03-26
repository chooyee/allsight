import { initGraph, closeGraph } from "../graph/graphClient.js";
import { rebuildVaultViews } from "./vaultProjector.js";

async function main() {
  await initGraph();
  const result = await rebuildVaultViews();
  console.log("[projection] Vault views rebuilt");
  console.log(
    JSON.stringify(
      {
        generated_at: result.generated_at,
        bank_views: result.bank_views,
        borrower_views: result.borrower_views,
        system_views: result.system_views,
      },
      null,
      2
    )
  );
  await closeGraph();
}

main().catch(async (error) => {
  console.error("[projection] Failed to rebuild vault views:", error);
  await closeGraph();
  process.exit(1);
});

