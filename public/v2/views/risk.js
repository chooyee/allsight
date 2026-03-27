import { formatNumber, requestJson, showError } from "../app.js";
import { renderHeatmap } from "../components/heatmap.js";
import { renderMonthSelectors, getMonthRange } from "../components/month-picker.js";
import { renderBarChart, renderSparkline } from "../components/chart.js";

let container = null;

export function mount(el) {
  container = el;
  container.innerHTML = `
    <div class="space-y-6">
      <div>
        <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Risk Dashboard</p>
        <h2 class="mt-2 font-display text-2xl font-semibold text-white">Entity Risk Signals</h2>
        <p class="mt-2 max-w-3xl text-sm text-mist/55">Signals are derived directly from event evidence and bank exposure context. This view prioritizes current pressure points rather than the legacy alert projection model.</p>
      </div>

      <div id="monthPickerContainer"></div>

      <div class="cortex-card rounded-[1.75rem] p-5">
        <div class="mb-4 flex items-center justify-between">
          <div>
            <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Banks × Risk Types</p>
            <h3 class="mt-1 text-lg font-semibold text-white">Signal Concentration Heatmap</h3>
          </div>
          <div class="text-right text-[10px] text-mist/40">
            <div>Cell value: signals / high-severity signals</div>
            <div>Heat: signal volume weighted by severity</div>
          </div>
        </div>
        <div id="heatmapContainer"></div>
      </div>

      <div class="cortex-card rounded-[1.75rem] p-5">
        <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Monthly Breakdown</p>
        <h3 class="mt-1 mb-4 text-lg font-semibold text-white">System Risk Trend</h3>
        <div id="systemTrendChart"></div>
      </div>

      <div class="cortex-card rounded-[1.75rem] p-5">
        <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Acceleration</p>
        <h3 class="mt-1 mb-4 text-lg font-semibold text-white">Emerging Risks</h3>
        <div id="emergingRisks" class="space-y-3"></div>
      </div>

      <div class="grid gap-5 xl:grid-cols-2">
        <div class="cortex-card rounded-[1.75rem] p-5">
          <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Severity Mix</p>
          <h3 class="mt-1 mb-4 text-lg font-semibold text-white">Current Signal Distribution</h3>
          <div id="severityDistribution" class="space-y-3"></div>
        </div>

        <div class="cortex-card rounded-[1.75rem] p-5">
          <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Top Entities</p>
          <h3 class="mt-1 mb-4 text-lg font-semibold text-white">Most Active Risk Subjects</h3>
          <div id="topEntities" class="space-y-2"></div>
        </div>
      </div>

      <div class="cortex-card rounded-[1.75rem] p-5">
        <p class="mb-3 font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">System Totals</p>
        <div id="systemMetrics" class="grid gap-3 grid-cols-2 md:grid-cols-4 lg:grid-cols-6"></div>
      </div>
    </div>
  `;

  renderMonthSelectors(container.querySelector("#monthPickerContainer"), {
    fromId: "riskFrom",
    toId: "riskTo",
    onChange: () => loadRiskData(),
  });

  loadRiskData();
}

export function unmount() {
  container = null;
}

function getSelectedRange() {
  return getMonthRange(container, { fromId: "riskFrom", toId: "riskTo" });
}

async function loadRiskData() {
  try {
    const { from, to } = getSelectedRange();
    const qs = new URLSearchParams();
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    const suffix = qs.toString() ? `?${qs}` : "";

    const [heatmap, summary, systemTrends, emerging] = await Promise.all([
      requestJson(`/api/v2/heatmap${suffix}`),
      requestJson("/api/dashboard/summary"),
      requestJson(`/api/v2/risk/system-trends${suffix}`),
      requestJson("/api/v2/risk/emerging?limit=5"),
    ]);

    renderHeatmap(container.querySelector("#heatmapContainer"), heatmap);
    renderSeverityDistribution(summary.riskDistribution || {});
    renderTopEntities(summary.topRiskEntities || []);
    renderSystemMetrics(summary.totals || {});
    renderSystemTrend(systemTrends);
    renderEmergingRisks(emerging);
  } catch (error) {
    showError(container, error.message, loadRiskData);
  }
}

function renderSystemTrend(data) {
  const target = container.querySelector("#systemTrendChart");
  const months = Array.isArray(data) ? data : [];

  if (!months.length) {
    target.innerHTML = `<p class="text-sm text-mist/50">No trend data available yet.</p>`;
    return;
  }

  renderBarChart(target, {
    stacks: {
      high: months.map((m) => m.high || 0),
      medium: months.map((m) => m.medium || 0),
      low: months.map((m) => m.low || 0),
    },
    xLabels: months.map((m) => m.month),
    colors: ["#ff7a59", "#f1cf6a", "#7cf0d7"],
    height: 220,
  });
}

function renderEmergingRisks(data) {
  const target = container.querySelector("#emergingRisks");
  const risks = Array.isArray(data) ? data : [];

  if (!risks.length) {
    target.innerHTML = `<p class="text-sm text-mist/50">No emerging risk patterns detected yet.</p>`;
    return;
  }

  const trendArrow = (trend) => {
    if (trend === "rising") return `<span class="text-flare">&#9650;</span>`;
    if (trend === "falling") return `<span class="text-cyan">&#9660;</span>`;
    return `<span class="text-mist/50">&#9654;</span>`;
  };

  const severityColor = (highCount, total) => {
    if (!total) return "text-mist/50";
    const ratio = highCount / total;
    if (ratio > 0.5) return "text-flare";
    if (ratio > 0.2) return "text-acid";
    return "text-cyan";
  };

  target.innerHTML = risks.map((risk) => {
    const sparkValues = (risk.recentMonths || []).map((m) => m.count);
    const sparkId = `spark-${risk.type.replace(/[^a-z0-9]/gi, "")}`;
    return `
      <div class="flex items-center gap-4 rounded-xl bg-night/45 p-3">
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2">
            <span class="text-sm font-medium text-white">${risk.type.replace(/_/g, " ")}</span>
            ${trendArrow(risk.trend)}
          </div>
          <p class="text-[10px] uppercase tracking-[0.18em] text-mist/40 mt-0.5">${risk.total} signals · ${risk.highCount} high</p>
        </div>
        <div id="${sparkId}" class="shrink-0"></div>
        <span class="font-mono text-lg font-semibold ${severityColor(risk.highCount, risk.total)}">${risk.total}</span>
      </div>
    `;
  }).join("");

  // Render sparklines after DOM is ready
  for (const risk of risks) {
    const sparkValues = (risk.recentMonths || []).map((m) => m.count);
    const sparkId = `spark-${risk.type.replace(/[^a-z0-9]/gi, "")}`;
    const el = target.querySelector(`#${sparkId}`);
    if (el && sparkValues.length > 1) {
      renderSparkline(el, sparkValues, { color: risk.trend === "rising" ? "#ff7a59" : "#7cf0d7", height: 28, width: 80 });
    }
  }
}

function renderSeverityDistribution(distribution) {
  const target = container.querySelector("#severityDistribution");
  const total = (distribution.high || 0) + (distribution.medium || 0) + (distribution.low || 0);
  const rows = [
    { label: "High", value: distribution.high || 0, color: "bg-flare", text: "text-flare" },
    { label: "Medium", value: distribution.medium || 0, color: "bg-acid", text: "text-acid" },
    { label: "Low", value: distribution.low || 0, color: "bg-cyan", text: "text-cyan" },
  ];

  if (!total) {
    target.innerHTML = `<p class="text-sm text-mist/50">No risk signals have been derived yet.</p>`;
    return;
  }

  target.innerHTML = rows.map((row) => {
    const pct = total ? (row.value / total) * 100 : 0;
    return `
      <div>
        <div class="mb-1 flex items-center justify-between">
          <span class="text-sm text-mist/80">${row.label}</span>
          <span class="font-mono text-xs ${row.text}">${row.value}</span>
        </div>
        <div class="h-2.5 overflow-hidden rounded-full bg-night/60">
          <div class="h-full rounded-full ${row.color}" style="width:${pct}%"></div>
        </div>
      </div>
    `;
  }).join("");
}

function renderTopEntities(entities) {
  const target = container.querySelector("#topEntities");

  if (!entities.length) {
    target.innerHTML = `<p class="text-sm text-mist/50">No ranked entities available yet.</p>`;
    return;
  }

  const maxSignals = Math.max(...entities.map((entity) => entity.signalCount || 0), 1);
  target.innerHTML = entities.slice(0, 8).map((entity) => {
    const pct = ((entity.signalCount || 0) / maxSignals) * 100;
    return `
      <div class="rounded-xl bg-night/45 p-3">
        <div class="mb-2 flex items-start justify-between gap-3">
          <div>
            <p class="text-sm text-white">${entity.name}</p>
            <p class="text-[10px] uppercase tracking-[0.18em] text-mist/40">${entity.role || "entity"}</p>
          </div>
          <div class="text-right">
            <p class="text-sm text-acid">${entity.signalCount}</p>
            <p class="text-[10px] text-mist/40">high ${entity.highRiskCount || 0}</p>
          </div>
        </div>
        <div class="h-1.5 overflow-hidden rounded-full bg-night/70">
          <div class="h-full rounded-full bg-acid" style="width:${pct}%"></div>
        </div>
      </div>
    `;
  }).join("");
}

function renderSystemMetrics(totals) {
  const metrics = [
    { label: "Banks", value: totals.banks, accent: "text-flare" },
    { label: "Entities", value: totals.entities, accent: "text-cyan" },
    { label: "Sectors", value: totals.sectors, accent: "text-cyan/80" },
    { label: "Events", value: totals.events, accent: "text-acid" },
    { label: "Signals", value: totals.signals, accent: "text-flare" },
    { label: "Articles", value: totals.articles, accent: "text-mist" },
  ];

  container.querySelector("#systemMetrics").innerHTML = metrics.map((metric) => `
    <div class="rounded-xl bg-night/50 p-3">
      <p class="text-[10px] uppercase text-mist/40">${metric.label}</p>
      <p class="mt-1 font-display text-2xl ${metric.accent}">${formatNumber(metric.value)}</p>
    </div>
  `).join("");
}
