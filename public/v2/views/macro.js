import { requestJson, showError } from "../app.js";

let container = null;

const STRAIT_GEOMETRY = {
  malacca_strait: { points: "190,230 250,180 305,200 270,275 210,265", labelX: 245, labelY: 225 },
  singapore_strait: { points: "300,250 342,238 365,252 336,274 302,268", labelX: 335, labelY: 258 },
  hormuz_strait: { points: "520,140 555,125 585,146 560,170 528,166", labelX: 558, labelY: 150 },
  suez_canal: { points: "430,120 448,95 470,100 462,140 438,136", labelX: 452, labelY: 120 },
  bab_el_mandeb: { points: "470,178 497,168 518,182 492,202 472,195", labelX: 495, labelY: 188 },
  panama_canal: { points: "36,206 70,186 92,212 64,236 36,228", labelX: 64, labelY: 214 },
  taiwan_strait: { points: "690,140 732,128 752,154 722,176 688,165", labelX: 722, labelY: 152 },
  south_china_sea_corridors: { points: "620,178 710,172 748,228 671,272 616,238", labelX: 683, labelY: 223 },
  sunda_strait: { points: "253,312 283,301 306,317 285,336 256,331", labelX: 282, labelY: 319 },
  lombok_strait: { points: "318,314 350,305 372,320 351,340 320,337", labelX: 350, labelY: 321 },
  makassar_strait: { points: "365,267 399,256 430,279 406,309 367,300", labelX: 396, labelY: 286 },
};

function stressToColor(score = 0) {
  if (score >= 80) return "#ff4d4d";
  if (score >= 65) return "#ff7a59";
  if (score >= 50) return "#f1cf6a";
  if (score >= 35) return "#9ad66f";
  return "#4fd2a7";
}

function gaugeClass(status) {
  if (status === "stressed") return "text-flare";
  if (status === "watch") return "text-acid";
  return "text-cyan";
}

export function mount(el) {
  container = el;
  container.innerHTML = `
    <div class="space-y-6">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Supervisor View</p>
          <h2 class="mt-2 font-display text-2xl font-semibold text-white">Macro Stress Monitor — Malaysia</h2>
          <p class="mt-2 max-w-3xl text-sm text-mist/55">Regional Stress Index combines financial, maritime, and geopolitical signals with source-level fallback and anomaly diagnostics.</p>
        </div>
        <button id="macroRefreshBtn" class="cortex-action px-4 py-2 font-mono text-[11px] uppercase tracking-[0.2em] text-cyan">Refresh Feed</button>
      </div>

      <div class="grid gap-4 md:grid-cols-3">
        <div class="cortex-card rounded-[1.25rem] p-4">
          <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/45">MYR Stability Gauge</p>
          <p id="kpiMyrStatus" class="mt-2 text-sm text-mist/70">Loading...</p>
          <p id="kpiMyrValue" class="mt-1 font-display text-3xl text-cyan">--</p>
        </div>
        <div class="cortex-card rounded-[1.25rem] p-4">
          <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/45">Trade Resilience Index</p>
          <p id="kpiTradeValue" class="mt-3 font-display text-3xl text-acid">--</p>
          <p class="mt-1 text-xs text-mist/55">% of normal Malacca flow</p>
        </div>
        <div class="cortex-card rounded-[1.25rem] p-4">
          <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/45">Aggregate RSI</p>
          <p id="kpiRsiValue" class="mt-3 font-display text-3xl text-flare">--</p>
          <p class="mt-1 text-xs text-mist/55">Weighted score (0-100)</p>
        </div>
      </div>

      <div class="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <div class="cortex-card rounded-[1.75rem] p-5">
          <div class="mb-3 flex items-center justify-between">
            <div>
              <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/45">Geospatial Risk Layer</p>
              <h3 class="mt-1 text-lg font-semibold text-white">Malacca-Centric Corridor Stress Map</h3>
            </div>
            <div id="mapAsOf" class="text-[11px] text-mist/45"></div>
          </div>
          <div id="macroMap" class="macro-map-shell"></div>
        </div>

        <div class="cortex-card rounded-[1.75rem] p-5">
          <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/45">Predictive Alerts</p>
          <h3 class="mt-1 mb-3 text-lg font-semibold text-white">Macro Stress Anomalies</h3>
          <div id="macroAlerts" class="space-y-3"></div>
        </div>
      </div>

      <div class="grid gap-5 lg:grid-cols-2">
        <div class="cortex-card rounded-[1.75rem] p-5">
          <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/45">Component Weights</p>
          <h3 class="mt-1 mb-4 text-lg font-semibold text-white">RSI Decomposition</h3>
          <div id="componentBreakdown" class="space-y-4"></div>
        </div>
        <div class="cortex-card rounded-[1.75rem] p-5">
          <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/45">Provider Health</p>
          <h3 class="mt-1 mb-4 text-lg font-semibold text-white">Source Status & Fallbacks</h3>
          <div id="sourceHealth" class="space-y-2"></div>
        </div>
      </div>
    </div>
  `;

  container.querySelector("#macroRefreshBtn")?.addEventListener("click", () => loadData(true));
  loadData(false);
}

export function unmount() {
  container = null;
}

async function loadData(forceRefresh) {
  try {
    const endpoint = forceRefresh ? "/api/v2/macro/overview?refresh=1" : "/api/v2/macro/overview";
    const data = await requestJson(endpoint);
    renderKpis(data);
    renderMap(data);
    renderAlerts(data.anomalies || []);
    renderComponents(data.components || {});
    renderSources(data.sourceHealth || {});
  } catch (error) {
    showError(container, error.message, () => loadData(forceRefresh));
  }
}

function renderKpis(data) {
  const myr = data?.kpis?.myrStabilityGauge || { status: "stable", value: 0 };
  const trade = Number(data?.kpis?.tradeResilienceIndex || 0);
  const rsi = Number(data?.aggregateRSI || 0);

  const statusEl = container.querySelector("#kpiMyrStatus");
  const valueEl = container.querySelector("#kpiMyrValue");
  statusEl.textContent = myr.status.toUpperCase();
  valueEl.className = `mt-1 font-display text-3xl ${gaugeClass(myr.status)}`;
  valueEl.textContent = myr.value.toFixed(3);

  container.querySelector("#kpiTradeValue").textContent = `${trade.toFixed(1)}%`;
  container.querySelector("#kpiRsiValue").textContent = rsi.toFixed(1);
  container.querySelector("#mapAsOf").textContent = `Updated: ${new Date(data.generatedAt).toLocaleString()}`;
}

function renderMap(data) {
  const straits = Array.isArray(data.straits) ? data.straits : [];
  const malaccaSnapshot = data?.components?.maritime?.breakdown?.malaccaSnapshot || {};
  const vesselDensity = Number(malaccaSnapshot.densityPerSqNm || 0);
  const vesselCount = Number(malaccaSnapshot.vesselCount || 0);
  const dwell = Number(malaccaSnapshot.avgDwellHours || 0);
  const heatRadius = Math.max(14, Math.min(48, vesselDensity * 2.8 + vesselCount / 65));
  const heatColor = vesselDensity > 8 ? "#ff4d4d" : vesselDensity > 5 ? "#ff7a59" : "#f1cf6a";

  const polygonMarkup = straits
    .map((strait) => {
      const geo = STRAIT_GEOMETRY[strait.id];
      if (!geo) return "";
      const score = Number(strait.stressScore || 0);
      const color = stressToColor(score);
      return `
        <g class="macro-strait" data-strait-id="${strait.id}">
          <polygon points="${geo.points}" fill="${color}" fill-opacity="0.55" stroke="${color}" stroke-width="1.2"></polygon>
          <text x="${geo.labelX}" y="${geo.labelY}" text-anchor="middle" class="macro-map-label">${strait.name}</text>
          <title>${strait.name} — Stress ${score.toFixed(1)}</title>
        </g>
      `;
    })
    .join("");

  const mapHtml = `
    <svg viewBox="0 0 780 390" class="w-full h-auto rounded-xl border border-line bg-night/55">
      <defs>
        <radialGradient id="malaccaHeat" cx="50%" cy="50%" r="60%">
          <stop offset="0%" stop-color="${heatColor}" stop-opacity="0.95"></stop>
          <stop offset="100%" stop-color="${heatColor}" stop-opacity="0"></stop>
        </radialGradient>
      </defs>

      <rect x="0" y="0" width="780" height="390" fill="url(#gridBg)"></rect>
      <g opacity="0.18">
        <path d="M0 320 C180 270 320 280 470 240 C570 212 660 180 780 160" stroke="#7cf0d7" stroke-width="1.2" fill="none"></path>
        <path d="M0 210 C160 180 280 200 440 170 C580 140 670 118 780 90" stroke="#7cf0d7" stroke-width="1" fill="none"></path>
      </g>

      ${polygonMarkup}

      <circle cx="252" cy="230" r="${heatRadius}" fill="url(#malaccaHeat)"></circle>
      <circle cx="252" cy="230" r="4" fill="${heatColor}"></circle>
      <text x="266" y="222" class="macro-map-stat">Density ${vesselDensity.toFixed(2)}</text>
      <text x="266" y="238" class="macro-map-stat">Vessels ${vesselCount}</text>
      <text x="266" y="254" class="macro-map-stat">Dwell ${dwell.toFixed(2)}h</text>
    </svg>
  `;

  container.querySelector("#macroMap").innerHTML = mapHtml;
}

function renderAlerts(anomalies) {
  const target = container.querySelector("#macroAlerts");
  if (!anomalies.length) {
    target.innerHTML = `<p class="text-sm text-mist/55">No macro anomalies currently triggered.</p>`;
    return;
  }

  target.innerHTML = anomalies
    .map((anomaly) => {
      const accent = anomaly.level === "high" ? "text-flare border-flare/40" : "text-acid border-acid/40";
      return `
        <article class="rounded-xl border bg-night/50 p-3 ${accent}">
          <p class="font-mono text-[10px] uppercase tracking-[0.2em]">${anomaly.level} anomaly</p>
          <p class="mt-1 text-sm text-mist/85">${anomaly.message}</p>
          <p class="mt-2 text-[11px] text-mist/55">corr=${Number(anomaly.correlation || 0).toFixed(3)} · ${anomaly.source || ""}</p>
        </article>
      `;
    })
    .join("");
}

function renderComponents(components) {
  const rows = [
    { key: "financial", label: "Financial Stress", color: "bg-flare" },
    { key: "maritime", label: "Maritime Stress", color: "bg-acid" },
    { key: "macroGeopolitical", label: "Macro/Geopolitical Stress", color: "bg-cyan" },
  ];

  container.querySelector("#componentBreakdown").innerHTML = rows
    .map((row) => {
      const item = components[row.key] || { score: 0, weight: 0 };
      const score = Number(item.score || 0);
      const pct = Math.max(0, Math.min(100, score));
      return `
        <div>
          <div class="mb-2 flex items-center justify-between">
            <span class="text-sm text-mist/85">${row.label}</span>
            <span class="font-mono text-xs text-mist/70">w=${Math.round((Number(item.weight || 0) * 100))}% · s=${score.toFixed(1)}</span>
          </div>
          <div class="h-2.5 overflow-hidden rounded-full bg-night/70">
            <div class="h-full rounded-full ${row.color}" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderSources(sourceHealth) {
  const entries = Object.entries(sourceHealth);
  if (!entries.length) {
    container.querySelector("#sourceHealth").innerHTML = `<p class="text-sm text-mist/55">No source diagnostics available.</p>`;
    return;
  }

  container.querySelector("#sourceHealth").innerHTML = entries
    .map(([source, info]) => {
      const status = info?.status || "unknown";
      const color = status.includes("live") ? "text-cyan" : status.includes("cache") || status.includes("stale") ? "text-acid" : "text-flare";
      const error = info?.error ? `<p class="mt-1 text-[11px] text-flare/80">${info.error}</p>` : "";
      return `
        <div class="rounded-lg border border-line bg-night/45 p-3">
          <div class="flex items-center justify-between gap-3">
            <p class="font-mono text-[11px] uppercase tracking-[0.2em] text-mist/80">${source}</p>
            <span class="text-xs ${color}">${status}</span>
          </div>
          ${error}
        </div>
      `;
    })
    .join("");
}

