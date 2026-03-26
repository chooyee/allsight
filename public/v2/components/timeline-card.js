/**
 * Render a timeline card for the causation swim-lane.
 * @param {Object} item - The data item (event, impact, signal, or alert)
 * @param {string} lane - The lane type: "event" | "impact" | "signal" | "alert"
 * @returns {string} HTML string
 */

const LANE_COLORS = {
  event: { bg: "bg-flare/10", border: "border-flare/25", text: "text-flare", dot: "bg-flare" },
  impact: { bg: "bg-[#4a9af5]/10", border: "border-[#4a9af5]/25", text: "text-[#4a9af5]", dot: "bg-[#4a9af5]" },
  signal: { bg: "bg-acid/10", border: "border-acid/25", text: "text-acid", dot: "bg-acid" },
  alert: { bg: "bg-[#ff4d6d]/10", border: "border-[#ff4d6d]/25", text: "text-[#ff4d6d]", dot: "bg-[#ff4d6d]" },
};

export function renderTimelineCard(item, lane) {
  const colors = LANE_COLORS[lane] || LANE_COLORS.event;
  const id = item.id || "";

  let title = "";
  let subtitle = "";
  let badges = "";
  let date = "";

  switch (lane) {
    case "event":
      title = item.title || "Untitled event";
      subtitle = item.source || "";
      date = item.date || "";
      badges = item.sentiment_score != null
        ? `<span class="rounded-full ${Number(item.sentiment_score) < 0 ? "bg-flare/15 text-flare" : "bg-cyan/15 text-cyan"} px-2 py-0.5 text-[9px]">${Number(item.sentiment_score).toFixed(2)}</span>`
        : "";
      break;
    case "impact":
      title = item.title || item.category || "Impact";
      badges = `
        ${item.category ? `<span class="rounded-full bg-acid/10 px-2 py-0.5 text-[9px] uppercase text-acid">${item.category}</span>` : ""}
        ${item.severity ? `<span class="rounded-full bg-cyan/10 px-2 py-0.5 text-[9px] uppercase text-cyan">${item.severity}</span>` : ""}
      `;
      subtitle = item.basel_lens || "";
      break;
    case "signal":
      title = item.action || "Signal";
      subtitle = item.consequence || "";
      date = item.date || item.signal_date || "";
      badges = item.impact_summary
        ? `<span class="rounded-full bg-acid/10 px-2 py-0.5 text-[9px] text-acid truncate max-w-[140px]" title="${item.impact_summary}">${item.impact_summary.slice(0, 30)}${item.impact_summary.length > 30 ? "…" : ""}</span>`
        : "";
      break;
    case "alert":
      title = `${item.bank || ""} → ${item.borrower || ""}`;
      date = item.date || item.alert_date || "";
      badges = `
        ${item.risk_score != null ? `<span class="rounded-full bg-[#ff4d6d]/15 px-2 py-0.5 text-[9px] font-semibold text-[#ff4d6d]">${Number(item.risk_score).toFixed(4)}</span>` : ""}
        ${item.status ? `<span class="rounded-full bg-white/10 px-2 py-0.5 text-[9px] text-mist/60">${item.status}</span>` : ""}
      `;
      subtitle = item.pillar3_reference || "";
      break;
  }

  return `
    <div class="timeline-card group relative flex-shrink-0 w-56 rounded-xl ${colors.bg} border ${colors.border} p-3 cursor-pointer hover:scale-[1.02] transition-transform" data-card-id="${id}" data-lane="${lane}">
      <div class="flex items-start gap-2 mb-2">
        <span class="mt-1 h-2 w-2 rounded-full ${colors.dot} flex-shrink-0"></span>
        <h4 class="text-sm font-medium text-white leading-tight truncate" title="${title}">${title}</h4>
      </div>
      ${date ? `<p class="text-[10px] text-mist/40 mb-1.5 pl-4">${date}</p>` : ""}
      ${subtitle ? `<p class="text-[10px] text-mist/50 pl-4 truncate" title="${subtitle}">${subtitle}</p>` : ""}
      ${badges ? `<div class="flex flex-wrap gap-1 mt-2 pl-4">${badges}</div>` : ""}
    </div>
  `;
}

export { LANE_COLORS };
