import { requestJson, cardClass, showLoading, showError, showEmpty, emit, state } from "../app.js";
import { openDrawer } from "../components/drawer.js";
import { renderTimelineCard, LANE_COLORS } from "../components/timeline-card.js";

let container = null;
let currentEntityId = null;

const LANES = [
  { key: "events", label: "News Events", lane: "event", color: "#ff7a59" },
  { key: "impacts", label: "Impact Assessments", lane: "impact", color: "#4a9af5" },
  { key: "signals", label: "Borrower Signals", lane: "signal", color: "#f1cf6a" },
  { key: "alerts", label: "Supervisory Alerts", lane: "alert", color: "#ff4d6d" },
];

export function mount(el) {
  container = el;
  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Causation Timeline</p>
          <h2 class="mt-2 font-display text-2xl font-semibold text-white">Entity → Event → Risk → Action → Impact → Consequence</h2>
          <p class="text-sm text-mist/50 mt-1">Select an entity to trace its full causation chain.</p>
        </div>
      </div>

      <!-- Entity Selector -->
      <div class="flex flex-wrap gap-3 items-end">
        <div class="grid gap-1.5">
          <span class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Entity type</span>
          <select id="entityType" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none cursor-pointer">
            <option value="borrower">Borrower</option>
            <option value="institution">Institution</option>
          </select>
        </div>
        <div class="grid gap-1.5 flex-1 min-w-[200px]">
          <span class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Select entity</span>
          <select id="entitySelect" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none cursor-pointer">
            <option value="">Loading...</option>
          </select>
        </div>
        <button id="loadChainBtn" class="cortex-action px-5 py-2 font-mono text-[11px] uppercase tracking-[0.2em] text-cyan">Load chain</button>
      </div>

      <!-- Causation Flow -->
      <div id="causationFlow" class="cortex-card rounded-[1.75rem] p-5">
        <div class="flex flex-col items-center justify-center py-12 text-center gap-3">
          <svg class="h-12 w-12 text-mist/20" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6"/></svg>
          <p class="text-sm text-mist/40">Select an entity and click "Load chain" to view the causation timeline.</p>
        </div>
      </div>

      <!-- Chain Summary -->
      <div id="chainSummary" class="hidden">
        <div class="grid gap-3 sm:grid-cols-4" id="chainMetrics"></div>
      </div>
    </div>
  `;

  loadEntityOptions();
  wireControls();

  // Auto-load if entity was passed via cross-view navigation
  if (state.selectedEntity) {
    currentEntityId = state.selectedEntity;
    state.selectedEntity = null;
    loadChain(currentEntityId);
  }
}

export function unmount() {
  container = null;
}

async function loadEntityOptions() {
  const typeSelect = container.querySelector("#entityType");
  const entitySelect = container.querySelector("#entitySelect");

  async function populate() {
    const type = typeSelect.value;
    entitySelect.innerHTML = `<option value="">Loading...</option>`;
    try {
      const summary = await requestJson("/api/dashboard/summary");
      if (type === "institution") {
        const graph = await requestJson("/api/dashboard/graph");
        const institutions = graph.nodes.filter((n) => n.type === "institution");
        entitySelect.innerHTML = institutions.length
          ? institutions.map((n) => `<option value="${n.id}">${n.label}</option>`).join("")
          : `<option value="">No institutions found</option>`;
      } else {
        const graph = await requestJson("/api/dashboard/graph");
        const borrowers = graph.nodes.filter((n) => n.type === "borrower");
        entitySelect.innerHTML = borrowers.length
          ? borrowers.map((n) => `<option value="${n.id}">${n.label}</option>`).join("")
          : `<option value="">No borrowers found</option>`;
      }

      // If we have a pre-selected entity, select it
      if (currentEntityId) {
        entitySelect.value = currentEntityId;
      }
    } catch (err) {
      entitySelect.innerHTML = `<option value="">Error loading entities</option>`;
    }
  }

  typeSelect.addEventListener("change", populate);
  await populate();
}

function wireControls() {
  container.querySelector("#loadChainBtn").addEventListener("click", () => {
    const entityId = container.querySelector("#entitySelect").value;
    if (entityId) loadChain(entityId);
  });
}

async function loadChain(entityId) {
  currentEntityId = entityId;
  const flow = container.querySelector("#causationFlow");
  flow.innerHTML = `<div class="p-8"><div class="skeleton h-8 w-48 mb-4"></div><div class="skeleton h-32 w-full"></div></div>`;

  try {
    const data = await requestJson(`/api/v2/causation/${encodeURIComponent(entityId)}`);
    renderCausationFlow(data);
    renderChainSummary(data);
  } catch (err) {
    showError(flow, err.message, () => loadChain(entityId));
  }
}

function renderCausationFlow(data) {
  const flow = container.querySelector("#causationFlow");
  const { entity, events, impacts, signals, alerts } = data;

  const laneData = { events, impacts, signals, alerts };
  const hasAnyData = events.length + impacts.length + signals.length + alerts.length > 0;

  if (!hasAnyData) {
    flow.innerHTML = `
      <div class="flex flex-col items-center justify-center py-12 text-center gap-3">
        <svg class="h-10 w-10 text-mist/20" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"/></svg>
        <p class="text-sm text-mist/40">No causation data found for <strong class="text-white">${entity.label}</strong>.</p>
        <p class="text-xs text-mist/30">Try ingesting news articles or running a crawl first.</p>
      </div>
    `;
    return;
  }

  // Render header
  let html = `
    <div class="flex items-center gap-3 mb-6">
      <span class="inline-block h-4 w-4 rounded-md ${entity.type === "institution" ? "bg-[#7c6aef]" : "bg-[#22c993]"}"></span>
      <h3 class="font-display text-xl text-white">${entity.label}</h3>
      <span class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/40">${entity.type}</span>
    </div>

    <!-- Flow Direction Indicator -->
    <div class="flex items-center gap-2 mb-5 text-[10px] text-mist/30">
      <span>EVENT</span>
      <svg class="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
      <span>IMPACT</span>
      <svg class="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
      <span>SIGNAL</span>
      <svg class="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
      <span>ALERT</span>
    </div>
  `;

  // Render swim lanes
  for (const laneDef of LANES) {
    const items = laneData[laneDef.key] || [];
    const colors = LANE_COLORS[laneDef.lane];

    html += `
      <div class="causation-lane">
        <div class="flex items-start gap-4">
          <div class="causation-lane-label pt-2 flex-shrink-0">
            <span class="flex items-center gap-1.5">
              <span class="h-2 w-2 rounded-full" style="background:${laneDef.color}"></span>
              ${laneDef.label}
            </span>
            <span class="block mt-1 text-[10px] text-mist/30">${items.length} item${items.length !== 1 ? "s" : ""}</span>
          </div>
          <div class="flex-1 overflow-x-auto scrollbar-thin">
            <div class="flex gap-3 pb-2 min-w-min">
              ${items.length
                ? items.map((item) => renderTimelineCard(item, laneDef.lane)).join("")
                : `<div class="flex items-center px-4 py-3 text-xs text-mist/30 italic">No ${laneDef.label.toLowerCase()} for this entity.</div>`
              }
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // SVG connector overlay placeholder
  html += `<div id="connectorOverlay" class="relative mt-2"></div>`;

  flow.innerHTML = html;

  // Wire card clicks to open drawer
  flow.querySelectorAll(".timeline-card").forEach((card) => {
    card.addEventListener("click", () => {
      const cardId = card.dataset.cardId;
      const lane = card.dataset.lane;
      const allItems = [...(data.events || []), ...(data.impacts || []), ...(data.signals || []), ...(data.alerts || [])];
      const item = allItems.find((i) => i.id === cardId);
      if (item) {
        openDrawer(`${lane.charAt(0).toUpperCase() + lane.slice(1)} Detail`, renderDetailDrawer(item, lane, data));
      }
    });
  });

  renderConnectors(data);
}

function renderDetailDrawer(item, lane, chainData) {
  let html = `<div class="space-y-4">`;
  html += `<pre class="rounded-xl bg-night/80 p-3 text-[11px] leading-5 text-mist/60 overflow-x-auto max-h-64 scrollbar-thin">${JSON.stringify(item, null, 2)}</pre>`;

  // Show linked items
  if (item.source_event_id) {
    const event = chainData.events.find((e) => e.id === item.source_event_id);
    if (event) {
      html += `
        <div class="rounded-xl bg-flare/5 border border-flare/15 p-3">
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-flare/60 mb-1">Source Event</p>
          <p class="text-sm text-white">${event.title}</p>
          <p class="text-xs text-mist/40 mt-1">${event.source} &middot; ${event.date}</p>
        </div>
      `;
    }
  }

  if (lane === "alert" && item.borrower) {
    html += `
      <button class="cortex-action px-4 py-2 font-mono text-[10px] uppercase tracking-[0.18em] text-cyan w-full" onclick="location.hash='#/graph'">View in Graph</button>
    `;
  }

  html += `</div>`;
  return html;
}

function renderConnectors(data) {
  const overlay = container?.querySelector("#connectorOverlay");
  if (!overlay) return;

  // Build a simple text-based connection summary instead of SVG
  // (SVG positioning across scrollable lanes is complex — text summary is more reliable)
  const connections = [];

  for (const chain of (data.chain || [])) {
    connections.push(chain);
  }

  if (connections.length) {
    overlay.innerHTML = `
      <div class="cortex-card rounded-xl p-3 mt-2">
        <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/40 mb-2">Causation Links (${connections.length})</p>
        <div class="grid gap-1 max-h-32 overflow-y-auto scrollbar-thin">
          ${connections.slice(0, 20).map((c) => `
            <div class="flex items-center gap-2 text-[11px] text-mist/50">
              <span class="text-white truncate max-w-[120px]" title="${c.from}">${c.from}</span>
              <svg class="h-3 w-3 flex-shrink-0 text-cyan/50" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
              <span class="font-mono text-[9px] text-mist/30">${c.relationship}</span>
              <svg class="h-3 w-3 flex-shrink-0 text-cyan/50" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
              <span class="text-white truncate max-w-[120px]" title="${c.to}">${c.to}</span>
            </div>
          `).join("")}
          ${connections.length > 20 ? `<p class="text-[10px] text-mist/30">…and ${connections.length - 20} more</p>` : ""}
        </div>
      </div>
    `;
  }
}

function renderChainSummary(data) {
  const summaryEl = container.querySelector("#chainSummary");
  const metricsEl = container.querySelector("#chainMetrics");
  summaryEl.classList.remove("hidden");

  const metrics = [
    { label: "Events", value: data.events?.length || 0, color: "text-flare" },
    { label: "Impacts", value: data.impacts?.length || 0, color: "text-[#4a9af5]" },
    { label: "Signals", value: data.signals?.length || 0, color: "text-acid" },
    { label: "Alerts", value: data.alerts?.length || 0, color: "text-[#ff4d6d]" },
  ];

  metricsEl.innerHTML = metrics.map((m) => `
    <div class="cortex-card rounded-xl p-3 text-center">
      <p class="text-[10px] uppercase text-mist/40">${m.label}</p>
      <p class="font-display text-2xl ${m.color} mt-1">${m.value}</p>
    </div>
  `).join("");
}
