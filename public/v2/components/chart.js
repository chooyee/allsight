const THEME = { flare: "#ff7a59", acid: "#f1cf6a", cyan: "#7cf0d7", mist: "#c8bfd0", night: "#141017" };
const DEFAULT_COLORS = [THEME.flare, THEME.acid, THEME.cyan, "#7c6aef", "#4a9af5", "#22c993"];
const FONT = "IBM Plex Mono, monospace";

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Stacked bar chart.
 * @param {HTMLElement} el
 * @param {{ stacks: Record<string, number[]>, xLabels: string[], colors?: string[], height?: number }} opts
 */
export function renderBarChart(el, { stacks, xLabels, colors = DEFAULT_COLORS, height = 200 }) {
  const keys = Object.keys(stacks);
  if (!keys.length || !xLabels.length) {
    el.innerHTML = `<p style="color:${THEME.mist};opacity:.45;font-size:12px">No trend data available.</p>`;
    return;
  }

  const pad = { top: 16, right: 12, bottom: 32, left: 36 };
  const w = el.clientWidth || 600;
  const chartW = w - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;

  // compute max stacked total per bar
  const totals = xLabels.map((_, i) => keys.reduce((s, k) => s + (stacks[k][i] || 0), 0));
  const maxVal = Math.max(...totals, 1);

  const barW = Math.max(8, Math.min(36, (chartW / xLabels.length) * 0.6));
  const gap = (chartW - barW * xLabels.length) / Math.max(xLabels.length - 1, 1);

  let bars = "";
  for (let i = 0; i < xLabels.length; i++) {
    const x = pad.left + i * (barW + gap);
    let y = pad.top + chartH;
    for (let k = 0; k < keys.length; k++) {
      const val = stacks[keys[k]][i] || 0;
      const h = (val / maxVal) * chartH;
      y -= h;
      bars += `<rect x="${x}" y="${y}" width="${barW}" height="${h}" fill="${colors[k % colors.length]}" rx="2" opacity="0.85">
        <title>${keys[k]}: ${val} (${xLabels[i]})</title>
      </rect>`;
    }
  }

  // x-axis labels (show every Nth to avoid overlap)
  const step = Math.ceil(xLabels.length / Math.floor(chartW / 48));
  let axisLabels = "";
  for (let i = 0; i < xLabels.length; i++) {
    if (i % step !== 0 && i !== xLabels.length - 1) continue;
    const x = pad.left + i * (barW + gap) + barW / 2;
    axisLabels += `<text x="${x}" y="${height - 4}" fill="${THEME.mist}" opacity="0.45" font-size="9" font-family="${FONT}" text-anchor="middle">${esc(xLabels[i].slice(5) || xLabels[i])}</text>`;
  }

  // y-axis ticks
  let yTicks = "";
  const tickCount = 4;
  for (let t = 0; t <= tickCount; t++) {
    const val = Math.round((maxVal / tickCount) * t);
    const y = pad.top + chartH - (t / tickCount) * chartH;
    yTicks += `<text x="${pad.left - 6}" y="${y + 3}" fill="${THEME.mist}" opacity="0.35" font-size="9" font-family="${FONT}" text-anchor="end">${val}</text>`;
    yTicks += `<line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="${THEME.mist}" stroke-opacity="0.08"/>`;
  }

  // legend
  let legend = "";
  keys.forEach((k, idx) => {
    const lx = pad.left + idx * 90;
    legend += `<rect x="${lx}" y="2" width="10" height="10" rx="2" fill="${colors[idx % colors.length]}"/>`;
    legend += `<text x="${lx + 14}" y="10" fill="${THEME.mist}" opacity="0.6" font-size="9" font-family="${FONT}">${esc(k)}</text>`;
  });

  el.innerHTML = `<svg width="${w}" height="${height}" xmlns="http://www.w3.org/2000/svg">${legend}${yTicks}${bars}${axisLabels}</svg>`;
}

/**
 * Multi-series line chart.
 * @param {HTMLElement} el
 * @param {{ series: Record<string, number[]>, xLabels: string[], colors?: string[], height?: number }} opts
 */
export function renderLineChart(el, { series, xLabels, colors = DEFAULT_COLORS, height = 180 }) {
  const keys = Object.keys(series);
  if (!keys.length || !xLabels.length) {
    el.innerHTML = `<p style="color:${THEME.mist};opacity:.45;font-size:12px">No trend data available.</p>`;
    return;
  }

  const pad = { top: 20, right: 12, bottom: 32, left: 36 };
  const w = el.clientWidth || 600;
  const chartW = w - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;

  const allVals = keys.flatMap((k) => series[k]);
  const maxVal = Math.max(...allVals, 1);

  function xPos(i) {
    return pad.left + (i / Math.max(xLabels.length - 1, 1)) * chartW;
  }
  function yPos(v) {
    return pad.top + chartH - (v / maxVal) * chartH;
  }

  let lines = "";
  keys.forEach((k, ki) => {
    const pts = series[k].map((v, i) => `${xPos(i)},${yPos(v)}`).join(" ");
    lines += `<polyline points="${pts}" fill="none" stroke="${colors[ki % colors.length]}" stroke-width="2" stroke-linejoin="round"/>`;
    series[k].forEach((v, i) => {
      lines += `<circle cx="${xPos(i)}" cy="${yPos(v)}" r="3" fill="${colors[ki % colors.length]}"><title>${k}: ${v} (${xLabels[i]})</title></circle>`;
    });
  });

  const step = Math.ceil(xLabels.length / Math.floor(chartW / 48));
  let axisLabels = "";
  for (let i = 0; i < xLabels.length; i++) {
    if (i % step !== 0 && i !== xLabels.length - 1) continue;
    axisLabels += `<text x="${xPos(i)}" y="${height - 4}" fill="${THEME.mist}" opacity="0.45" font-size="9" font-family="${FONT}" text-anchor="middle">${esc(xLabels[i].slice(5) || xLabels[i])}</text>`;
  }

  let yTicks = "";
  const tickCount = 4;
  for (let t = 0; t <= tickCount; t++) {
    const val = Math.round((maxVal / tickCount) * t);
    const y = pad.top + chartH - (t / tickCount) * chartH;
    yTicks += `<text x="${pad.left - 6}" y="${y + 3}" fill="${THEME.mist}" opacity="0.35" font-size="9" font-family="${FONT}" text-anchor="end">${val}</text>`;
    yTicks += `<line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="${THEME.mist}" stroke-opacity="0.08"/>`;
  }

  let legend = "";
  keys.forEach((k, idx) => {
    const lx = pad.left + idx * 100;
    legend += `<line x1="${lx}" y1="8" x2="${lx + 12}" y2="8" stroke="${colors[idx % colors.length]}" stroke-width="2"/>`;
    legend += `<text x="${lx + 16}" y="11" fill="${THEME.mist}" opacity="0.6" font-size="9" font-family="${FONT}">${esc(k)}</text>`;
  });

  el.innerHTML = `<svg width="${w}" height="${height}" xmlns="http://www.w3.org/2000/svg">${legend}${yTicks}${lines}${axisLabels}</svg>`;
}

/**
 * Compact sparkline.
 * @param {HTMLElement} el
 * @param {number[]} values
 * @param {{ color?: string, height?: number, width?: number }} opts
 */
export function renderSparkline(el, values, { color = THEME.cyan, height = 24, width = 80 } = {}) {
  if (!values.length) {
    el.innerHTML = "";
    return;
  }

  const maxVal = Math.max(...values, 1);
  const pad = 2;
  const chartW = width - pad * 2;
  const chartH = height - pad * 2;

  const pts = values.map((v, i) => {
    const x = pad + (i / Math.max(values.length - 1, 1)) * chartW;
    const y = pad + chartH - (v / maxVal) * chartH;
    return `${x},${y}`;
  }).join(" ");

  el.innerHTML = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
}
