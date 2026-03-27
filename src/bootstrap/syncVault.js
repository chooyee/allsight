import { slugify } from "../utils/config.js";
import {
  ensureTimeNodes,
  initGraph,
  linkEntityToEvent,
  linkEntityToSector,
  linkEventToMonth,
  upsertEntity,
  upsertEvent,
  upsertSector,
} from "../graph/graphClient.js";
import {
  listBanks,
  listSectorSummaries,
  listBorrowerDossiers,
} from "../vault/vaultReader.js";

function buildExposureEventId(bankName, borrowerName) {
  return `evt-exposure-${slugify(bankName)}-${slugify(borrowerName)}`;
}

export async function syncVaultToGraph() {
  await initGraph();

  const bankSlugs = listBanks();
  let totalSectors = 0;
  let totalBorrowers = 0;
  const snapshotMonth = new Date().toISOString().slice(0, 7);

  for (const bankSlug of bankSlugs) {
    const bankName = bankSlug.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
    const bankId = `org-${bankSlug}`;

    await upsertEntity({
      id: bankId,
      name: bankName,
      type: "organization",
      role: "bank",
      country: "MY",
    });

    const sectors = listSectorSummaries(bankName);
    for (const sector of sectors) {
      const sectorName = sector.meta.sector_name;
      const sectorId = await upsertSector({ name: sectorName });
      await linkEntityToSector(bankId, sectorId);
      totalSectors += 1;
    }

    const borrowers = listBorrowerDossiers(bankName);
    for (const borrower of borrowers) {
      const borrowerName = borrower.meta.borrower_name;
      const borrowerId = `org-${slugify(borrowerName)}`;
      const sectorId = await upsertSector({ name: borrower.meta.sector || "unknown" });

      await upsertEntity({
        id: borrowerId,
        name: borrowerName,
        type: "organization",
        role: "company",
        country: "MY",
        sector: borrower.meta.sector || "",
      });
      await linkEntityToSector(borrowerId, sectorId);

      const eventId = buildExposureEventId(bankName, borrowerName);
      await upsertEvent({
        id: eventId,
        type: "credit_growth",
        actor: bankId,
        metrics: {
          exposure_value: Number(borrower.meta.exposure_value || 0),
          facility_type: borrower.meta.facility_type || "Term Loan",
          pillar3_reference: borrower.meta.pillar3_reference || "Table 8.3",
        },
        time: snapshotMonth,
        summary: `${bankName} exposure to ${borrowerName}`,
        articleId: "",
      });
      await linkEntityToEvent(bankId, eventId);
      await linkEntityToEvent(borrowerId, eventId);

      const timeNodes = await ensureTimeNodes(snapshotMonth);
      if (timeNodes?.monthId) {
        await linkEventToMonth(eventId, timeNodes.monthId);
      }

      totalBorrowers += 1;
    }

    console.log(`[sync] ${bankName}: ${sectors.length} sectors, ${borrowers.length} borrowers synced to graph`);
  }

  return { banks: bankSlugs.length, sectors: totalSectors, borrowers: totalBorrowers };
}