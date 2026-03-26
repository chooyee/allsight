import { slugify } from "../utils/config.js";
import { query, initGraph } from "../graph/graphClient.js";
import {
  listBanks,
  listSectorSummaries,
  listBorrowerDossiers,
} from "../vault/vaultReader.js";

/**
 * Sync vault markdown files into the Kuzu graph.
 * Reads all banks/sectors/borrowers from the vault and upserts them as graph
 * nodes and edges using MERGE (idempotent).
 *
 * @returns {{ banks: number, sectors: number, borrowers: number }}
 */
export async function syncVaultToGraph() {
  await initGraph();

  const bankSlugs = listBanks();
  let totalSectors = 0;
  let totalBorrowers = 0;

  for (const bankSlug of bankSlugs) {
    const bankName = bankSlug
      .replace(/-/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
    const institutionId = `inst-${bankSlug}`;

    // Upsert Institution node
    await query(
      `MERGE (i:Institution {institution_id: $id})
       SET i.name = $name, i.country = $country, i.dsib_status = $dsib`,
      { id: institutionId, name: bankName, country: "MY", dsib: "D-SIB" }
    );

    // Sync sectors
    const sectors = listSectorSummaries(bankName);
    for (const s of sectors) {
      const sectorName = s.meta.sector_name;
      const sectorId = `sector-${slugify(sectorName)}`;

      await query(
        `MERGE (s:Sector {sector_id: $id})
         SET s.sector_name = $name`,
        { id: sectorId, name: sectorName }
      );

      await query(
        `MATCH (i:Institution {institution_id: $instId}),
               (s:Sector {sector_id: $sectorId})
         MERGE (i)-[:EXPOSED_TO_SECTOR {
           exposure_value: $exposure,
           risk_weight: $rw,
           pillar3_reference: $ref
         }]->(s)`,
        {
          instId: institutionId,
          sectorId,
          exposure: s.meta.exposure_value || 0,
          rw: s.meta.risk_weight || 1.0,
          ref: s.meta.pillar3_reference || "Table 6.1",
        }
      );

      totalSectors++;
    }

    // Sync borrowers
    const borrowers = listBorrowerDossiers(bankName);
    for (const b of borrowers) {
      const borrowerName = b.meta.borrower_name;
      const borrowerId = `borrower-${slugify(borrowerName)}`;
      const sectorId = `sector-${slugify(b.meta.sector || "unknown")}`;

      await query(
        `MERGE (b:Borrower {borrower_id: $id})
         SET b.borrower_name = $name, b.country = $country, b.sector_id = $sectorId`,
        {
          id: borrowerId,
          name: borrowerName,
          country: "MY",
          sectorId,
        }
      );

      await query(
        `MATCH (b:Borrower {borrower_id: $bId}),
               (s:Sector {sector_id: $sId})
         MERGE (b)-[:BELONGS_TO_SECTOR]->(s)`,
        { bId: borrowerId, sId: sectorId }
      );

      await query(
        `MATCH (i:Institution {institution_id: $instId}),
               (b:Borrower {borrower_id: $bId})
         MERGE (i)-[:EXPOSED_TO_BORROWER {
           exposure_value: $exposure,
           facility_type: $facility,
           pillar3_reference: $ref
         }]->(b)`,
        {
          instId: institutionId,
          bId: borrowerId,
          exposure: b.meta.exposure_value || 0,
          facility: b.meta.facility_type || "Term Loan",
          ref: b.meta.pillar3_reference || "Table 8.3",
        }
      );

      totalBorrowers++;
    }

    console.log(
      `[sync] ${bankName}: ${sectors.length} sectors, ${borrowers.length} borrowers synced to graph`
    );
  }

  return { banks: bankSlugs.length, sectors: totalSectors, borrowers: totalBorrowers };
}
