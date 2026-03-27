import {
  getEntityDetail,
  getGraphSnapshot,
  getRiskHeatmap,
  listEntities,
  listEvents,
  listNewsEvents,
  listRiskSignals,
  listSectors,
} from "../graph/graphQueries.js";

export async function getDashboardSummary() {
  const [entities, sectors, events, articles, signals, graph] = await Promise.all([
    listEntities(),
    listSectors(),
    listEvents(100),
    listNewsEvents(100),
    listRiskSignals(100),
    getGraphSnapshot(),
  ]);

  const bankSignals = signals.filter((signal) => signal.entity_role === "bank");
  const bankEntities = entities.filter((entity) => entity.role === "bank");
  const signalCountByEntity = new Map();

  for (const signal of bankSignals) {
    const existing = signalCountByEntity.get(signal.entity_id) || {
      signalCount: 0,
      highRiskCount: 0,
      latestSignal: null,
    };
    existing.signalCount += 1;
    existing.highRiskCount += signal.severity === "high" ? 1 : 0;
    if (!existing.latestSignal) existing.latestSignal = signal;
    signalCountByEntity.set(signal.entity_id, existing);
  }

  const banks = bankEntities.map((entity) => {
    const signalInfo = signalCountByEntity.get(entity.id) || {
      signalCount: 0,
      highRiskCount: 0,
      latestSignal: null,
    };

    return {
      id: entity.id,
      name: entity.name,
      signalCount: signalInfo.signalCount,
      highRiskCount: signalInfo.highRiskCount,
      latestSignal: signalInfo.latestSignal,
      sectorCount: entity.sectors.length,
    };
  });

  const riskDistribution = {
    high: signals.filter((signal) => signal.severity === "high").length,
    medium: signals.filter((signal) => signal.severity === "medium").length,
    low: signals.filter((signal) => signal.severity === "low").length,
  };

  const topRiskEntities = [...signals]
    .reduce((accumulator, signal) => {
      const key = signal.entity_id || signal.entity_name || signal.id;
      const existing = accumulator.get(key) || {
        id: signal.entity_id,
        name: signal.entity_name || signal.entity_id,
        role: signal.entity_role || "entity",
        signalCount: 0,
        highRiskCount: 0,
        latestSignal: signal,
      };
      existing.signalCount += 1;
      existing.highRiskCount += signal.severity === "high" ? 1 : 0;
      accumulator.set(key, existing);
      return accumulator;
    }, new Map());

  return {
    totals: {
      banks: bankEntities.length,
      entities: entities.length,
      sectors: sectors.length,
      events: events.length,
      signals: signals.length,
      articles: articles.length,
      nodes: graph.nodes.length,
      edges: graph.edges.length,
    },
    banks,
    recentEvents: events.slice(0, 12),
    recentArticles: articles.slice(0, 12),
    recentSignals: signals.slice(0, 12),
    riskDistribution,
    topRiskEntities: [...topRiskEntities.values()]
      .sort((left, right) => right.signalCount - left.signalCount)
      .slice(0, 10),
  };
}

export async function getHeatmapSummary(from = "", to = "") {
  const raw = await getRiskHeatmap(from, to);
  const maxHeatBasis = Math.max(
    ...raw.cells.map((cell) => Math.max((cell.signal_count || 0) * (cell.avg_severity || 0), cell.high_count || 0)),
    1
  );

  const cells = raw.cells.map((cell) => ({
    ...cell,
    heat: Math.max((cell.signal_count * (cell.avg_severity || 0)) / maxHeatBasis, (cell.high_count || 0) / maxHeatBasis),
  }));

  return {
    banks: raw.banks,
    riskTypes: raw.riskTypes,
    columnLabel: raw.columnLabel,
    cells,
  };
}

export async function getBankDetail(bankName) {
  const detail = await getEntityDetail(bankName);
  return detail || { bankName, entity: null, events: [], risks: [] };
}
