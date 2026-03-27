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
import { storageService } from "../storage/storageService.js";

function buildExposureEventId(bankName, borrowerName) {
  return `evt-exposure-${slugify(bankName)}-${slugify(borrowerName)}`;
}

export async function bootstrapBank(pillar3) {
  const { bank_name, sectors, borrowers = [] } = pillar3;
  const bankId = `org-${slugify(bank_name)}`;
  const snapshotMonth = new Date().toISOString().slice(0, 7);

  console.log(`[bootstrap] Initializing bank: ${bank_name}`);
  await initGraph();

  await upsertEntity({
    id: bankId,
    name: bank_name,
    type: "organization",
    role: "bank",
    country: "MY",
  });

  for (const sector of sectors) {
    const sectorId = await upsertSector({ name: sector.name });
    await linkEntityToSector(bankId, sectorId);
    storageService.projectBootstrapSector(bank_name, sector);
  }

  for (const borrower of borrowers) {
    const borrowerId = `org-${slugify(borrower.name)}`;
    const sectorId = await upsertSector({ name: borrower.sector || "unknown" });
    await upsertEntity({
      id: borrowerId,
      name: borrower.name,
      type: "organization",
      role: "company",
      country: borrower.country || "MY",
      sector: borrower.sector || "",
    });
    await linkEntityToSector(borrowerId, sectorId);

    const eventId = buildExposureEventId(bank_name, borrower.name);
    await upsertEvent({
      id: eventId,
      type: "credit_growth",
      actor: bankId,
      metrics: {
        exposure_value: Number(borrower.exposure || 0),
        facility_type: borrower.facility_type || "Term Loan",
        pillar3_reference: borrower.pillar3_reference || "Table 8.3",
      },
      time: snapshotMonth,
      summary: `${bank_name} exposure to ${borrower.name}`,
      articleId: "",
    });
    await linkEntityToEvent(bankId, eventId);
    await linkEntityToEvent(borrowerId, eventId);

    const timeNodes = await ensureTimeNodes(snapshotMonth);
    if (timeNodes?.monthId) {
      await linkEventToMonth(eventId, timeNodes.monthId);
    }

    storageService.projectBootstrapBorrower(bank_name, borrower);
  }

  storageService.projectBootstrapSnapshot(bank_name, pillar3);
  console.log(`[bootstrap] ${bank_name}: ${sectors.length} sectors, ${borrowers.length} borrowers loaded.`);
}