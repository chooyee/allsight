import { slugify } from "../utils/config.js";
import { query, initGraph } from "../graph/graphClient.js";
import { storageService } from "../storage/storageService.js";

/**
 * Bootstrap a bank from Pillar 3 disclosure data.
 *
 * @param {object} pillar3 - Structured Pillar 3 JSON
 * @param {string} pillar3.bank_name
 * @param {Array<{name: string, exposure: number}>} pillar3.sectors
 * @param {Array<{name: string, sector: string, exposure: number}>} pillar3.borrowers
 */
export async function bootstrapBank(pillar3) {
  const { bank_name, sectors, borrowers = [] } = pillar3;
  const bankSlug = slugify(bank_name);
  const institutionId = `inst-${bankSlug}`;

  console.log(`[bootstrap] Initializing bank: ${bank_name}`);
  await initGraph();

  // 1. Create Institution node
  await query(
    `MERGE (i:Institution {institution_id: $id})
     SET i.name = $name, i.country = $country, i.dsib_status = $dsib`,
    { id: institutionId, name: bank_name, country: "MY", dsib: "D-SIB" }
  );

  // 2. Create Sector nodes and exposure edges
  for (const sector of sectors) {
    const sectorId = `sector-${slugify(sector.name)}`;

    await query(
      `MERGE (s:Sector {sector_id: $id})
       SET s.sector_name = $name`,
      { id: sectorId, name: sector.name }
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
        exposure: sector.exposure,
        rw: sector.risk_weight || 1.0,
        ref: sector.pillar3_reference || "Table 6.1",
      }
    );

    storageService.projectBootstrapSector(bank_name, sector);
  }

  // 3. Create Borrower nodes and exposure edges
  for (const borrower of borrowers) {
    const borrowerId = `borrower-${slugify(borrower.name)}`;
    const sectorId = `sector-${slugify(borrower.sector)}`;

    await query(
      `MERGE (b:Borrower {borrower_id: $id})
       SET b.borrower_name = $name, b.country = $country, b.sector_id = $sectorId`,
      {
        id: borrowerId,
        name: borrower.name,
        country: borrower.country || "MY",
        sectorId,
      }
    );

    // Borrower → Sector edge
    await query(
      `MATCH (b:Borrower {borrower_id: $bId}),
             (s:Sector {sector_id: $sId})
       MERGE (b)-[:BELONGS_TO_SECTOR]->(s)`,
      { bId: borrowerId, sId: sectorId }
    );

    // Institution → Borrower exposure edge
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
        exposure: borrower.exposure,
        facility: borrower.facility_type || "Term Loan",
        ref: borrower.pillar3_reference || "Table 8.3",
      }
    );

    storageService.projectBootstrapBorrower(bank_name, borrower);
  }

  // 4. Write Pillar 3 snapshot
  storageService.projectBootstrapSnapshot(bank_name, pillar3);

  console.log(
    `[bootstrap] ${bank_name}: ${sectors.length} sectors, ${borrowers.length} borrowers loaded.`
  );
}
