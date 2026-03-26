import { formatExposure } from "../app.js";
import { openDrawer } from "./drawer.js";

/**
 * Render a banks × sectors heatmap into the given container.
 * @param {HTMLElement} el
 * @param {{ banks: string[], sectors: string[], cells: Array<{bank, sector, exposure, risk_weight, borrower_count, signal_count, heat}> }} data
 */
export function renderHeatmap(el, data) {
  const { banks, sectors, cells } = data;
  if (!banks.length || !sectors.length) {
    el.innerHTML = `<p class="text-sm text-mist/50">No bank-sector exposure data available.</p>`;
    return;
  }

  const cellMap = new Map();
  for (const c of cells) cellMap.set(`${c.bank}::${c.sector}`, c);

  el.innerHTML = `
    <div class="overflow-x-auto scrollbar-thin">
      <table class="w-full border-collapse">
        <thead>
          <tr>
            <th class="sticky left-0 z-10 bg-dusk/90 px-3 py-2 text-left font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50">Bank \\ Sector</th>
            ${sectors.map((s) => `<th class="px-2 py-2 text-center font-mono text-[10px] uppercase tracking-[0.16em] text-mist/50 whitespace-nowrap" title="${s}">${s.length > 12 ? s.slice(0, 12) + "…" : s}</th>`).join("")}
          </tr>
        </thead>
        <tbody>
          ${banks.map((bank) => `
            <tr>
              <td class="sticky left-0 z-10 bg-dusk/90 px-3 py-1.5 font-mono text-[11px] text-mist/70 whitespace-nowrap">${bank}</td>
              ${sectors.map((sector) => {
                const cell = cellMap.get(`${bank}::${sector}`);
                if (!cell) return `<td class="px-1 py-1"><div class="heatmap-cell bg-night/40 text-mist/20">—</div></td>`;
                const heat = cell.heat || 0;
                const bg = heatColor(heat);
                const textColor = heat > 0.5 ? "text-night" : "text-mist/80";
                return `<td class="px-1 py-1"><div class="heatmap-cell ${textColor}" style="background:${bg}" data-bank="${bank}" data-sector="${sector}" title="${bank} / ${sector}\nExposure: ${formatExposure(cell.exposure)}\nWeight: ${cell.risk_weight}\nBorrowers: ${cell.borrower_count}\nSignals: ${cell.signal_count}">${cell.signal_count > 0 ? cell.signal_count + "s" : ""}</div></td>`;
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
      const sector = cell.dataset.sector;
      const c = cellMap.get(`${bank}::${sector}`);
      if (c) {
        openDrawer(`${bank} — ${sector}`, `
          <div class="space-y-4">
            <div class="grid grid-cols-2 gap-3">
              <div class="rounded-xl bg-night/60 p-3">
                <p class="text-[10px] uppercase text-mist/40">Exposure</p>
                <p class="font-display text-xl text-white mt-1">${formatExposure(c.exposure)}</p>
              </div>
              <div class="rounded-xl bg-night/60 p-3">
                <p class="text-[10px] uppercase text-mist/40">Risk Weight</p>
                <p class="font-display text-xl text-cyan mt-1">${c.risk_weight}</p>
              </div>
              <div class="rounded-xl bg-night/60 p-3">
                <p class="text-[10px] uppercase text-mist/40">Borrowers</p>
                <p class="font-display text-xl text-acid mt-1">${c.borrower_count}</p>
              </div>
              <div class="rounded-xl bg-night/60 p-3">
                <p class="text-[10px] uppercase text-mist/40">Signals</p>
                <p class="font-display text-xl text-flare mt-1">${c.signal_count}</p>
              </div>
            </div>
            <div class="rounded-xl bg-night/60 p-3">
              <p class="text-[10px] uppercase text-mist/40">Heat Score</p>
              <div class="mt-2 h-3 rounded-full bg-night/80 overflow-hidden">
                <div class="h-full rounded-full" style="width:${Math.round(c.heat * 100)}%;background:${heatColor(c.heat)}"></div>
              </div>
              <p class="text-xs text-mist/50 mt-1">${(c.heat * 100).toFixed(1)}%</p>
            </div>
          </div>
        `);
      }
    });
  });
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
