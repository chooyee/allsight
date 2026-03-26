/**
 * AllSight — Multi-Bank Supervisory Intelligence Platform
 *
 * Demo execution flow:
 * 1. Bootstrap two banks with Pillar 3 data
 * 2. Ingest a news article mentioning a shared borrower
 * 3. Run risk evaluation and generate alerts
 * 4. Query cross-bank exposure overlap
 */

import { bootstrapBank } from "./bootstrap/bootstrapBank.js";
import { ingestNews } from "./ingestion/newsIngestion.js";
import { evaluateRisk } from "./risk/riskEngine.js";
import { findCrossBankOverlap, findSectorConcentration } from "./graph/graphQueries.js";
import { closeGraph } from "./graph/graphClient.js";
import { listAlerts } from "./vault/vaultReader.js";

// ── Sample Pillar 3 Data ──

const maybankPillar3 = {
  bank_name: "Maybank",
  // Data derived from Table 13: Industry Analysis (Page 25)
  sectors: [
    {
      name: "Finance, Insurance, Real Estate & Business",
      exposure: 323_781_685_000, // RM323.78B 
      risk_weight: 0.69 // Derived from avg. RWA/EAD for corporate finance segments 
    },
    {
      name: "Wholesale, Retail Trade, Restaurants & Hotels",
      exposure: 57_560_161_000, // RM57.56B 
      risk_weight: 0.85
    },
    {
      name: "Manufacturing",
      exposure: 52_972_062_000, // RM52.97B 
      risk_weight: 0.82
    },
    {
      name: "Construction",
      exposure: 35_104_197_000, // RM35.10B 
      risk_weight: 1.05 // Construction typically carries higher RW in stressed cycles [cite: 676, 534]
    },
    {
      name: "Transport, Storage & Communication",
      exposure: 22_366_255_000, // RM22.37B 
      risk_weight: 0.78
    },
    {
      name: "Mining & Quarrying",
      exposure: 12_178_345_000, // RM12.18B 
      risk_weight: 1.15
    },
  ],
  // Representative high-exposure entities for cross-bank monitoring
  borrowers: [
    {
      name: "National Infrastructure Corp (Placeholder)",
      sector: "Construction",
      exposure: 4_200_000_000 // Scaled to represent a 'Top 50' exposure
    },
    {
      name: "Global Tech Manufacturing Bhd (Placeholder)",
      sector: "Manufacturing",
      exposure: 2_850_000_000
    },
    {
      name: "Regional Property Development Group (Placeholder)",
      sector: "Finance, Insurance, Real Estate & Business",
      exposure: 5_100_000_000
    },
    {
      name: "Primary Energy Resources Ltd (Placeholder)",
      sector: "Mining & Quarrying",
      exposure: 1_250_000_000
    },
  ],
};

// ── Sample News Article ──


async function main() {
  console.log("═══════════════════════════════════════════════");
  console.log("  AllSight — Supervisory Intelligence Platform");
  console.log("═══════════════════════════════════════════════\n");

  // Step 1: Bootstrap banks
  console.log("── Step 1: Bootstrap Banks ──\n");
  await bootstrapBank(maybankPillar3);


  // Step 2: Ingest news
  console.log("\n── Step 2: Ingest News ──\n");
  const ingestionResult = await ingestNews(sampleArticle);

  // Step 3: Evaluate risk and generate alerts
  console.log("\n── Step 3: Risk Evaluation ──\n");
  const alerts = await evaluateRisk(ingestionResult, sampleArticle);

  console.log(`\n${alerts.length} alert(s) generated.`);
  for (const alert of alerts) {
    console.log(`  → ${alert.bank}: ${alert.borrower} (score: ${alert.risk_score.toFixed(4)})`);
  }

  // Step 4: Cross-bank analysis
  console.log("\n── Step 4: Cross-Bank Analysis ──\n");

  const overlap = await findCrossBankOverlap();
  if (overlap.length > 0) {
    console.log("Shared borrower exposures:");
    for (const row of overlap) {
      console.log(
        `  ${row.borrower}: ${row.bank1} (RM${(row.exposure1 / 1e6).toFixed(0)}M) ↔ ${row.bank2} (RM${(row.exposure2 / 1e6).toFixed(0)}M)`
      );
    }
  } else {
    console.log("No cross-bank exposure overlap detected.");
  }

  const concentration = await findSectorConcentration("Construction");
  if (concentration.length > 0) {
    console.log("\nConstruction sector concentration:");
    for (const row of concentration) {
      console.log(
        `  ${row.bank} → ${row.borrower}: RM${(row.exposure / 1e6).toFixed(0)}M`
      );
    }
  }

  // Step 5: Summary
  console.log("\n── Vault Summary ──\n");
  for (const bankName of ["Maybank", "CIMB"]) {
    const bankAlerts = listAlerts(bankName);
    console.log(`${bankName}: ${bankAlerts.length} alert(s)`);
    for (const a of bankAlerts) {
      console.log(`  - ${a.filename}: score=${a.meta.risk_score}`);
    }
  }

  await closeGraph();
  console.log("\nDone.");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
