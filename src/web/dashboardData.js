import { storageService } from "../storage/storageService.js";
import {
  getGraphSnapshot,
  getRiskHeatmap,
  listImpactAssessments,
  listInstitutions,
  listNewsEvents,
  listSectors,
} from "../graph/graphQueries.js";

function titleCaseFromSlug(slug) {
  return slug.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export async function getDashboardSummary() {
  const [institutions, sectors, newsEvents, impacts, graph] = await Promise.all([
    listInstitutions(),
    listSectors(),
    listNewsEvents(100),
    listImpactAssessments(20),
    getGraphSnapshot(),
  ]);

  const bankSlugs = await storageService.listProjectedBanks();
  const banks = await Promise.all(bankSlugs.map(async (slug) => {
    const bankName = titleCaseFromSlug(slug);
    const [alerts, borrowers] = await Promise.all([
      storageService.listProjectedAlerts(bankName),
      storageService.listProjectedBorrowerDossiers(bankName),
    ]);

    return {
      slug,
      name: bankName,
      alertCount: alerts.length,
      borrowerCount: borrowers.length,
      latestAlert: alerts[0]?.meta ?? null,
    };
  }));

  return {
    totals: {
      banks: institutions.length,
      sectors: sectors.length,
      newsEvents: newsEvents.length,
      impacts: impacts.length,
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      alerts: banks.reduce((sum, bank) => sum + bank.alertCount, 0),
    },
    banks,
    recentNews: newsEvents,
    recentImpacts: impacts,
  };
}

export async function getHeatmapSummary() {
  const raw = await getRiskHeatmap();
  const maxExposure = Math.max(...raw.cells.map((c) => c.exposure || 0), 1);
  const maxWeight = Math.max(...raw.cells.map((c) => c.risk_weight || 0), 1);

  const cells = raw.cells.map((cell) => ({
    ...cell,
    heat: ((cell.exposure / maxExposure) * (cell.risk_weight / maxWeight)),
  }));

  return { banks: raw.banks, sectors: raw.sectors, cells };
}

export async function getBankDetail(bankName) {
  const [alerts, borrowers] = await Promise.all([
    storageService.listProjectedAlerts(bankName),
    storageService.listProjectedBorrowerDossiers(bankName),
  ]);

  return {
    bankName,
    alerts,
    borrowers,
  };
}
