import { requestJson, cardClass, formatExposure, formatNumber, showLoading, showError, emit } from "../app.js";
import { renderHeatmap } from "../components/heatmap.js";

let container = null;

export function mount(el) {
  container = el;
  container.innerHTML = `
    <div class="space-y-6">
      <div>
        <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Risk Dashboard</p>
        <h2 class="mt-2 font-display text-2xl font-semibold text-white">Portfolio Risk Posture</h2>
      </div>

      <!-- Risk Heatmap -->
      <div class="cortex-card rounded-[1.75rem] p-5">
        <div class="flex items-center justify-between mb-4">
          <div>
            <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Banks × Sectors</p>
            <h3 class="text-lg font-semibold text-white mt-1">Exposure Heatmap</h3>
          </div>
          <div class="flex gap-2 text-[10px] text-mist/40">
            <span class="flex items-center gap-1"><span class="inline-block h-3 w-6 rounded-sm" style="background:rgba(124,240,215,0.3)"></span>Low</span>
            <span class="flex items-center gap-1"><span class="inline-block h-3 w-6 rounded-sm" style="background:rgba(241,207,106,0.6)"></span>Medium</span>
            <span class="flex items-center gap-1"><span class="inline-block h-3 w-6 rounded-sm" style="background:rgba(255,122,89,0.85)"></span>High</span>
          </div>
        </div>
        <div id="heatmapContainer"></div>
      </div>

      <div class="grid gap-5 xl:grid-cols-2">
        <!-- Alert Severity Distribution -->
        <div class="cortex-card rounded-[1.75rem] p-5">
          <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Alert Severity</p>
          <h3 class="text-lg font-semibold text-white mt-1 mb-4">Distribution by Risk Score</h3>
          <div id="alertBars" class="space-y-3"></div>
        </div>

        <!-- Top Borrowers by Signal Count -->
        <div class="cortex-card rounded-[1.75rem] p-5">
          <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Signal Hotspots</p>
          <h3 class="text-lg font-semibold text-white mt-1 mb-4">Top Borrowers by Signal Count</h3>
          <div id="topBorrowers" class="space-y-2"></div>
        </div>
      </div>

      <!-- System Metrics Strip -->
      <div class="cortex-card rounded-[1.75rem] p-5">
        <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50 mb-3">System Totals</p>
        <div id="systemMetrics" class="grid gap-3 grid-cols-2 md:grid-cols-4 lg:grid-cols-6"></div>
      </div>
    </div>
  `;

  loadRiskData();
}

export function unmount() {
  container = null;
}

async function loadRiskData() {
  try {
    const [heatmap, summary] = await Promise.all([
      requestJson("/api/v2/heatmap"),
      requestJson("/api/dashboard/summary"),
    ]);

    renderHeatmap(container.querySelector("#heatmapContainer"), heatmap);
    renderAlertBars(summary);
    renderTopBorrowers(heatmap);
    renderSystemMetrics(summary);
  } catch (err) {
    showError(container, err.message, loadRiskData);
  }
}

function renderAlertBars(summary) {
  const bars = container.querySelector("#alertBars");
  const banks = summary.banks || [];

  if (!banks.length || !banks.some((b) => b.alertCount > 0)) {
    bars.innerHTML = `<p class="text-sm text-mist/50">No alerts in the system.</p>`;
    return;
  }

  const maxAlerts = Math.max(...banks.map((b) => b.alertCount), 1);

  bars.innerHTML = banks
    .filter((b) => b.alertCount > 0)
    .sort((a, b) => b.alertCount - a.alertCount)
    .map((bank) => {
      const pct = (bank.alertCount / maxAlerts) * 100;
      const score = bank.latestAlert?.risk_score || 0;
      const color = score > 0.6 ? "bg-flare" : score > 0.3 ? "bg-acid" : "bg-cyan";
      return `
        <div>
          <div class="flex items-center justify-between mb-1">
            <span class="text-sm text-mist/80">${bank.name}</span>
            <span class="font-mono text-xs text-mist/50">${bank.alertCount} alerts</span>
          </div>
          <div class="h-2.5 rounded-full bg-night/60 overflow-hidden">
            <div class="h-full rounded-full ${color} transition-all" style="width:${pct}%"></div>
          </div>
          ${bank.latestAlert ? `<p class="text-[10px] text-mist/40 mt-0.5">Latest score: ${score}</p>` : ""}
        </div>
      `;
    }).join("");
}

function renderTopBorrowers(heatmap) {
  const topEl = container.querySelector("#topBorrowers");

  // Aggregate signal counts per borrower/sector across all banks
  const signalCells = heatmap.cells.filter((c) => c.signal_count > 0).sort((a, b) => b.signal_count - a.signal_count).slice(0, 10);

  if (!signalCells.length) {
    topEl.innerHTML = `<p class="text-sm text-mist/50">No borrower signals detected yet.</p>`;
    return;
  }

  const maxSignals = signalCells[0]?.signal_count || 1;
  topEl.innerHTML = signalCells.map((c) => {
    const pct = (c.signal_count / maxSignals) * 100;
    return `
      <div class="flex items-center gap-3">
        <div class="flex-1">
          <div class="flex items-center justify-between mb-1">
            <span class="text-sm text-mist/80">${c.bank} — ${c.sector}</span>
            <div class="flex items-center gap-2">
              <span class="text-xs text-mist/40">${formatExposure(c.exposure)}</span>
              <span class="rounded-full bg-acid/15 px-1.5 py-0.5 text-[9px] font-semibold text-acid">${c.signal_count}s</span>
            </div>
          </div>
          <div class="h-1.5 rounded-full bg-night/60 overflow-hidden">
            <div class="h-full rounded-full bg-acid transition-all" style="width:${pct}%"></div>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function renderSystemMetrics(summary) {
  const metrics = [
    { label: "Banks", value: summary.totals.banks, accent: "text-flare" },
    { label: "Sectors", value: summary.totals.sectors, accent: "text-cyan" },
    { label: "Nodes", value: summary.totals.nodes, accent: "text-cyan/80" },
    { label: "Edges", value: summary.totals.edges, accent: "text-acid" },
    { label: "Alerts", value: summary.totals.alerts, accent: "text-flare" },
    { label: "Impacts", value: summary.totals.impacts, accent: "text-flare" },
  ];

  container.querySelector("#systemMetrics").innerHTML = metrics.map((m) => `
    <div class="rounded-xl bg-night/50 p-3">
      <p class="text-[10px] uppercase text-mist/40">${m.label}</p>
      <p class="font-display text-2xl ${m.accent} mt-1">${formatNumber(m.value)}</p>
    </div>
  `).join("");
}
