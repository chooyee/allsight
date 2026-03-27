import { formatExposure, requestJson } from "../app.js";
import { openDrawer } from "./drawer.js";

/**
 * Render a banks × dimensions heatmap into the given container.
 * @param {HTMLElement} el
 * @param {{ banks: string[], sectors?: string[], riskTypes?: string[], columnLabel?: string, cells: Array<object> }} data
 */
export function renderHeatmap(el, data) {
  const banks = data.banks || [];
  const columns = data.riskTypes || data.sectors || [];
  const cells = data.cells || [];
  const columnLabel = data.columnLabel || (data.riskTypes ? "Risk Type" : "Sector");

  if (!banks.length || !columns.length) {
    el.innerHTML = `<p class="text-sm text-mist/50">No heatmap data available.</p>`;
    return;
  }

  const cellMap = new Map();
  for (const cell of cells) {
    cellMap.set(`${cell.bank}::${cell.risk_type || cell.sector}`, cell);
  }

  el.innerHTML = `
    <div class="overflow-x-auto scrollbar-thin">
      <table class="w-full border-collapse">
        <thead>
          <tr>
            <th class="sticky left-0 z-10 bg-dusk/90 px-3 py-2 text-left font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50">Bank \\ ${columnLabel}</th>
            ${columns.map((column) => `<th class="px-2 py-2 text-center font-mono text-[10px] uppercase tracking-[0.16em] text-mist/50 whitespace-nowrap" title="${column}">${column.length > 14 ? `${column.slice(0, 14)}…` : column}</th>`).join("")}
          </tr>
        </thead>
        <tbody>
          ${banks.map((bank) => `
            <tr>
              <td class="sticky left-0 z-10 bg-dusk/90 px-3 py-1.5 font-mono text-[11px] text-mist/70 whitespace-nowrap">${bank}</td>
              ${columns.map((column) => {
                const cell = cellMap.get(`${bank}::${column}`);
                if (!cell) return `<td class="px-1 py-1"><div class="heatmap-cell bg-night/40 text-mist/20">—</div></td>`;
                const heat = cell.heat || 0;
                const bg = heatColor(heat);
                const textColor = heat > 0.5 ? "text-night" : "text-mist/80";
                const signalLabel = cell.high_count ? `${cell.signal_count}/${cell.high_count}` : `${cell.signal_count}`;
                return `<td class="px-1 py-1"><div class="heatmap-cell ${textColor}" style="background:${bg}" data-bank="${bank}" data-column="${column}" title="${bank} / ${column}\nSignals: ${cell.signal_count}\nAvg severity: ${(cell.avg_severity || 0).toFixed(2)}\nHigh severity: ${cell.high_count || 0}">${signalLabel}</div></td>`;
              }).join("")}
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;

  // Wire cell clicks
  el.querySelectorAll(".heatmap-cell[data-bank]").forEach((cell) => {
    cell.addEventListener("click", () => {
      const bank = cell.dataset.bank;
      const column = cell.dataset.column;
      const c = cellMap.get(`${bank}::${column}`);
      if (c) openCellDrawer(bank, column, c);
    });
  });
}

async function openCellDrawer(bank, column, cellData) {
  openDrawer(`${bank} — ${column}`, `
    <div class="space-y-4">
      <div class="grid grid-cols-2 gap-3">
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Signals</p>
          <p class="font-display text-xl text-white mt-1">${cellData.signal_count}</p>
        </div>
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Average Severity</p>
          <p class="font-display text-xl text-cyan mt-1">${(cellData.avg_severity || 0).toFixed(2)}</p>
        </div>
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">High Severity</p>
          <p class="font-display text-xl text-acid mt-1">${cellData.high_count || 0}</p>
        </div>
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Indicative Exposure</p>
          <p class="font-display text-xl text-flare mt-1">${formatExposure(cellData.exposure || 0)}</p>
        </div>
      </div>
      <div class="rounded-xl bg-night/60 p-3">
        <p class="text-[10px] uppercase text-mist/40">Heat Score</p>
        <div class="mt-2 h-3 rounded-full bg-night/80 overflow-hidden">
          <div class="h-full rounded-full" style="width:${Math.round(cellData.heat * 100)}%;background:${heatColor(cellData.heat)}"></div>
        </div>
        <p class="text-xs text-mist/50 mt-1">${(cellData.heat * 100).toFixed(1)}%</p>
      </div>
      <div>
        <p class="text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Individual Signals</p>
        <div id="drawerSignalList" class="space-y-2">
          <p class="text-xs text-mist/40 animate-pulse">Loading signals…</p>
        </div>
      </div>
    </div>
  `);

  // Fetch individual signals for this entity + risk type
  try {
    const entityId = cellData.entity_id || bank;
    const qs = new URLSearchParams({ type: column });
    const fromEl = document.querySelector("#riskFrom");
    const toEl = document.querySelector("#riskTo");
    if (fromEl?.value) qs.set("from", fromEl.value);
    if (toEl?.value) qs.set("to", toEl.value);

    const signals = await requestJson(`/api/entities/${encodeURIComponent(entityId)}/signals?${qs}`);
    const listEl = document.querySelector("#drawerSignalList");
    if (!listEl) return;

    if (!signals.length) {
      listEl.innerHTML = `<p class="text-xs text-mist/40">No individual signals found.</p>`;
      return;
    }

    listEl.innerHTML = signals.map((sig) => {
      const sevColor = sig.severity === "high" ? "text-flare" : sig.severity === "medium" ? "text-acid" : "text-cyan";
      const sevBg = sig.severity === "high" ? "bg-flare/15" : sig.severity === "medium" ? "bg-acid/15" : "bg-cyan/15";
      return `
        <div class="rounded-lg bg-night/50 p-3">
          <div class="flex items-start justify-between gap-2 mb-1">
            <span class="text-xs ${sevColor} ${sevBg} rounded px-1.5 py-0.5 font-mono uppercase">${sig.severity || "?"}</span>
            <span class="text-[10px] text-mist/40">${sig.month || ""}</span>
          </div>
          <p class="text-sm text-white mt-1">${sig.rationale || sig.type || ""}</p>
          ${sig.event_summary ? `<p class="text-xs text-mist/50 mt-1">${sig.event_summary}</p>` : ""}
          ${sig.article_title ? `<p class="text-xs text-cyan/70 mt-1 cursor-pointer hover:text-cyan" onclick="window.location.hash='#/timeline?entity=${encodeURIComponent(entityId)}'">${sig.article_title}</p>` : ""}
        </div>
      `;
    }).join("");
  } catch {
    const listEl = document.querySelector("#drawerSignalList");
    if (listEl) listEl.innerHTML = `<p class="text-xs text-flare/60">Failed to load signals.</p>`;
  }
}

function heatColor(heat) {
  // Transition: cyan (low) → acid (medium) → flare (high)
  if (heat <= 0.5) {
    const t = heat / 0.5;
    return interpolateColor([124, 240, 215], [241, 207, 106], t, 0.15 + t * 0.4);
  }
  const t = (heat - 0.5) / 0.5;
  return interpolateColor([241, 207, 106], [255, 122, 89], t, 0.55 + t * 0.35);
}

function interpolateColor(from, to, t, alpha) {
  const r = Math.round(from[0] + (to[0] - from[0]) * t);
  const g = Math.round(from[1] + (to[1] - from[1]) * t);
  const b = Math.round(from[2] + (to[2] - from[2]) * t);
  return `rgba(${r},${g},${b},${alpha})`;
}
