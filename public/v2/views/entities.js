import { emit, requestJson, showError, state } from "../app.js";
import { openDrawer } from "../components/drawer.js";
import { renderLineChart } from "../components/chart.js";

let container = null;
let miniCy = null;
let allEntities = [];
let selectedEntityId = "";

const ROLE_ORDER = ["bank", "company", "regulator", "person", "other"];
const ROLE_LABEL = {
  bank: "Bank",
  company: "Company",
  regulator: "Regulator",
  person: "Person",
  other: "Other",
};
const ROLE_COLOR = {
  bank: "#7c6aef",
  company: "#22c993",
  regulator: "#f1cf6a",
  person: "#ff7a59",
  other: "#9aa5b1",
};

function getEntityBucket(entity) {
  if (entity.type === "person") return "person";
  if (ROLE_ORDER.includes(entity.role)) return entity.role;
  return "other";
}

function getEntityBadge(entity) {
  const bucket = getEntityBucket(entity);
  if (bucket === "other") {
    return entity.role || entity.type || "other";
  }
  return entity.role || entity.type;
}

export function mount(el) {
  container = el;
  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Entity Map</p>
          <h2 class="mt-2 font-display text-2xl font-semibold text-white">Banks, Companies, Regulators, People</h2>
          <p class="mt-2 max-w-3xl text-sm text-mist/55">Browse the graph from the entity layer. Each detail panel shows direct events, derived risk signals, and a one-hop neighborhood.</p>
        </div>
        <div class="flex gap-2">
          <input id="entitySearch" type="text" placeholder="Search entities..." class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none w-64" />
          <select id="entityRole" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none">
            <option value="">All roles</option>
            <option value="bank">Bank</option>
            <option value="company">Company</option>
            <option value="regulator">Regulator</option>
            <option value="person">Person</option>
            <option value="other">Other</option>
          </select>
        </div>
      </div>

      <div class="grid gap-5 xl:grid-cols-[360px_1fr]">
        <div class="cortex-card rounded-[1.75rem] p-4 overflow-y-auto scrollbar-thin" style="max-height:calc(100vh - 190px)">
          <div id="entityList" class="space-y-4"></div>
        </div>

        <div class="space-y-4">
          <div class="cortex-card rounded-[1.75rem] p-3">
            <div id="miniGraph" class="graph-stage rounded-[1.4rem]" style="height:360px"></div>
          </div>
          <div id="entityDetail" class="cortex-card rounded-[1.75rem] p-5 text-sm text-mist/50">Select an entity to inspect its events and signals.</div>
        </div>
      </div>
    </div>
  `;

  container.querySelector("#entitySearch").addEventListener("input", renderEntityList);
  container.querySelector("#entityRole").addEventListener("change", renderEntityList);
  loadEntities();
}

export function unmount() {
  if (miniCy) {
    miniCy.destroy();
    miniCy = null;
  }
  container = null;
}

async function loadEntities() {
  try {
    allEntities = await requestJson("/api/entities");
    renderEntityList();

    const preselected = state.selectedEntity || allEntities[0]?.id || "";
    state.selectedEntity = null;
    if (preselected) {
      selectEntity(preselected);
    }
  } catch (error) {
    showError(container.querySelector("#entityList"), error.message, loadEntities);
  }
}

function getFilteredEntities() {
  const query = container.querySelector("#entitySearch").value.trim().toLowerCase();
  const role = container.querySelector("#entityRole").value;

  return allEntities.filter((entity) => {
    if (role && getEntityBucket(entity) !== role) return false;
    if (!query) return true;
    return [entity.name, entity.role, entity.type, entity.sector, ...(entity.sectors || []).map((sector) => sector.name)]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
}

function renderEntityList() {
  const target = container.querySelector("#entityList");
  const filtered = getFilteredEntities();

  if (!filtered.length) {
    target.innerHTML = `<p class="text-sm text-mist/50">No entities match the current filters.</p>`;
    return;
  }

  const groups = ROLE_ORDER
    .map((role) => ({ role, items: filtered.filter((entity) => getEntityBucket(entity) === role) }))
    .filter((group) => group.items.length);

  target.innerHTML = groups.map((group) => `
    <div>
      <p class="mb-2 font-mono text-[10px] uppercase tracking-[0.24em] text-mist/45">${ROLE_LABEL[group.role] || group.role} (${group.items.length})</p>
      <div class="space-y-1.5">
        ${group.items.map((entity) => `
          <button type="button" class="entity-row w-full rounded-xl border px-3 py-2.5 text-left transition ${entity.id === selectedEntityId ? "border-cyan bg-white/[0.04]" : "border-transparent hover:border-line hover:bg-white/[0.02]"}" data-entity-id="${entity.id}">
            <div class="flex items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="inline-block h-3 w-3 rounded-sm" style="background:${ROLE_COLOR[getEntityBucket(entity)] || "#9aa5b1"}"></span>
                  <span class="truncate text-sm text-white">${entity.name}</span>
                </div>
                <p class="mt-1 truncate text-[10px] uppercase tracking-[0.16em] text-mist/40">${getEntityBadge(entity)}${entity.sector ? ` · ${entity.sector}` : ""}</p>
              </div>
              <span class="text-[10px] text-mist/35">${(entity.sectors || []).length || 0} sectors</span>
            </div>
          </button>
        `).join("")}
      </div>
    </div>
  `).join("");

  target.querySelectorAll("[data-entity-id]").forEach((button) => {
    button.addEventListener("click", () => selectEntity(button.dataset.entityId));
  });
}

async function selectEntity(entityId) {
  selectedEntityId = entityId;
  renderEntityList();

  const detailEl = container.querySelector("#entityDetail");
  detailEl.innerHTML = `<div class="grid gap-3"><div class="skeleton h-8 w-56"></div><div class="skeleton h-24"></div><div class="skeleton h-24"></div></div>`;

  try {
    const [detail, graph] = await Promise.all([
      requestJson(`/api/entities/${encodeURIComponent(entityId)}`),
      requestJson(`/api/graph/explore?entry=entity&id=${encodeURIComponent(entityId)}&depth=1`),
    ]);
    renderMiniGraph(graph);
    renderEntityDetail(detail);
  } catch (error) {
    showError(detailEl, error.message, () => selectEntity(entityId));
  }
}

function renderMiniGraph(graph) {
  const target = container.querySelector("#miniGraph");
  const elements = [
    ...(graph.nodes || []).map((node) => ({ data: { id: node.id, label: node.label, type: node.type } })),
    ...(graph.edges || []).map((edge) => ({ data: { id: edge.id, source: edge.source, target: edge.target, type: edge.type } })),
  ];

  if (miniCy) miniCy.destroy();
  miniCy = window.cytoscape({
    container: target,
    elements,
    layout: { name: "cose", animate: false, padding: 30 },
    style: [
      {
        selector: "node",
        style: {
          label: "data(label)",
          color: "#edf0f7",
          "font-size": 11,
          "text-wrap": "wrap",
          "text-max-width": 90,
          width: 28,
          height: 28,
          "background-color": "#9aa5b1",
          "border-width": 2,
          "border-color": "rgba(255,255,255,0.12)",
        },
      },
      { selector: 'node[type = "Entity"]', style: { "background-color": "#7c6aef" } },
      { selector: 'node[type = "Event"]', style: { "background-color": "#ff7a59", shape: "round-rectangle", width: 38, height: 32 } },
      { selector: 'node[type = "RiskSignal"]', style: { "background-color": "#f1cf6a", shape: "diamond", width: 34, height: 34 } },
      { selector: 'node[type = "Article"]', style: { "background-color": "#22c993", shape: "round-rectangle", width: 42, height: 30 } },
      { selector: 'node[type = "Sector"]', style: { "background-color": "#4a9af5" } },
      { selector: 'node[type = "Month"]', style: { "background-color": "#9aa5b1", shape: "hexagon" } },
      { selector: "edge", style: { width: 2, "line-color": "rgba(124, 106, 239, 0.45)", opacity: 0.85, "curve-style": "bezier" } },
    ],
  });
}

function renderEntityDetail(detail) {
  const entity = detail.entity;
  const events = detail.events || [];
  const risks = detail.risks || [];
  const target = container.querySelector("#entityDetail");

  // Build risk snapshot — group risks by type
  const riskByType = new Map();
  for (const risk of risks) {
    const key = risk.type || "unknown";
    if (!riskByType.has(key)) riskByType.set(key, { type: key, high: 0, medium: 0, low: 0, total: 0 });
    const bucket = riskByType.get(key);
    bucket.total++;
    if (risk.severity === "high") bucket.high++;
    else if (risk.severity === "medium") bucket.medium++;
    else bucket.low++;
  }
  const riskSnapshot = [...riskByType.values()].sort((a, b) => b.total - a.total);

  target.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div class="flex items-center gap-2">
            <span class="inline-block h-3 w-3 rounded-sm" style="background:${ROLE_COLOR[getEntityBucket(entity)] || "#9aa5b1"}"></span>
            <p class="font-mono text-[10px] uppercase tracking-[0.22em] text-mist/45">${getEntityBadge(entity)}</p>
          </div>
          <h3 class="mt-2 font-display text-xl text-white">${entity.name}</h3>
          <p class="mt-2 text-sm text-mist/55">${entity.sector || (entity.sectors || []).map((sector) => sector.name).join(", ") || "No sector assigned"}</p>
        </div>
        <button id="openTimelineBtn" class="cortex-action px-4 py-2 font-mono text-[10px] uppercase tracking-[0.18em] text-cyan">Open timeline</button>
      </div>

      <div class="grid gap-3 md:grid-cols-3">
        <div class="rounded-xl bg-night/45 p-3">
          <p class="text-[10px] uppercase text-mist/40">Events</p>
          <p class="mt-1 font-display text-2xl text-flare">${events.length}</p>
        </div>
        <div class="rounded-xl bg-night/45 p-3">
          <p class="text-[10px] uppercase text-mist/40">Risk Signals</p>
          <p class="mt-1 font-display text-2xl text-acid">${risks.length}</p>
        </div>
        <div class="rounded-xl bg-night/45 p-3">
          <p class="text-[10px] uppercase text-mist/40">High Severity</p>
          <p class="mt-1 font-display text-2xl text-cyan">${risks.filter((risk) => risk.severity === "high").length}</p>
        </div>
      </div>

      ${riskSnapshot.length ? `
      <div>
        <p class="mb-2 font-mono text-[10px] uppercase tracking-[0.22em] text-mist/45">Risk Profile</p>
        <div class="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          ${riskSnapshot.map((rs) => {
            const mainSev = rs.high > 0 ? "high" : rs.medium > 0 ? "medium" : "low";
            const sevColor = mainSev === "high" ? "text-flare" : mainSev === "medium" ? "text-acid" : "text-cyan";
            const sevBg = mainSev === "high" ? "bg-flare/10" : mainSev === "medium" ? "bg-acid/10" : "bg-cyan/10";
            return `
              <div class="rounded-xl ${sevBg} p-3">
                <div class="flex items-center justify-between">
                  <span class="text-xs text-white">${rs.type.replace(/_/g, " ")}</span>
                  <span class="font-mono text-sm ${sevColor}">${rs.total}</span>
                </div>
                <div class="mt-1 flex gap-2 text-[10px]">
                  ${rs.high ? `<span class="text-flare">${rs.high}H</span>` : ""}
                  ${rs.medium ? `<span class="text-acid">${rs.medium}M</span>` : ""}
                  ${rs.low ? `<span class="text-cyan">${rs.low}L</span>` : ""}
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
      ` : ""}

      <div>
        <p class="mb-2 font-mono text-[10px] uppercase tracking-[0.22em] text-mist/45">Risk Timeline</p>
        <div id="entityRiskTrend" class="rounded-xl bg-night/30 p-3">
          <p class="text-xs text-mist/40 animate-pulse">Loading trend data…</p>
        </div>
      </div>

      <div class="grid gap-4 xl:grid-cols-2">
        <div>
          <p class="mb-2 font-mono text-[10px] uppercase tracking-[0.22em] text-mist/45">Recent Events</p>
          <div class="space-y-2">
            ${events.slice(0, 8).map((event) => `
              <button type="button" class="event-row w-full rounded-xl bg-night/45 p-3 text-left hover:bg-night/60" data-event-id="${event.id}">
                <div class="flex items-start justify-between gap-3">
                  <div>
                    <p class="text-sm text-white">${event.summary || event.type}</p>
                    <p class="mt-1 text-[10px] uppercase tracking-[0.16em] text-mist/40">${event.type}${event.month_id ? ` · ${event.month_id}` : ""}</p>
                  </div>
                  <span class="text-[10px] text-mist/35">${event.article_source || "graph"}</span>
                </div>
              </button>
            `).join("") || `<p class="text-sm text-mist/50">No events linked to this entity.</p>`}
          </div>
        </div>

        <div>
          <p class="mb-2 font-mono text-[10px] uppercase tracking-[0.22em] text-mist/45">Derived Risk Signals</p>
          <div class="space-y-2">
            ${risks.slice(0, 8).map((risk) => `
              <div class="rounded-xl bg-night/45 p-3">
                <div class="flex items-start justify-between gap-3">
                  <div>
                    <p class="text-sm text-white">${risk.type}</p>
                    <p class="mt-1 text-[10px] uppercase tracking-[0.16em] text-mist/40">${risk.severity} · ${risk.month_id || risk.time || "undated"}</p>
                  </div>
                  <span class="rounded-full px-2 py-0.5 text-[9px] uppercase ${risk.severity === "high" ? "bg-flare/15 text-flare" : risk.severity === "medium" ? "bg-acid/15 text-acid" : "bg-cyan/15 text-cyan"}">${risk.severity}</span>
                </div>
                <p class="mt-2 text-xs leading-5 text-mist/60">${risk.rationale || "No rationale recorded."}</p>
                ${risk.event_summary ? `<p class="mt-1 text-[10px] text-mist/40">Event: ${risk.event_summary}</p>` : ""}
                ${risk.article_title ? `<p class="mt-1 text-[10px] text-cyan/60">Source: ${risk.article_title}</p>` : ""}
                <button type="button" class="evidence-btn mt-2 text-[10px] font-mono uppercase tracking-[0.16em] text-cyan/70 hover:text-cyan" data-risk-id="${risk.id}">View Evidence</button>
              </div>
            `).join("") || `<p class="text-sm text-mist/50">No risk signals linked to this entity.</p>`}
          </div>
        </div>
      </div>
    </div>
  `;

  target.querySelector("#openTimelineBtn")?.addEventListener("click", () => {
    emit("navigate", { hash: "#/timeline", entity: entity.id });
  });

  target.querySelectorAll(".event-row").forEach((button) => {
    button.addEventListener("click", () => openArticleDrawer(button.dataset.eventId));
  });

  target.querySelectorAll(".evidence-btn").forEach((button) => {
    button.addEventListener("click", () => openEvidenceDrawer(button.dataset.riskId));
  });

  // Load entity risk trend chart
  loadEntityRiskTrend(entity.id);
}

async function loadEntityRiskTrend(entityId) {
  const trendEl = container?.querySelector("#entityRiskTrend");
  if (!trendEl) return;

  try {
    const data = await requestJson(`/api/v2/risk/entity-trends/${encodeURIComponent(entityId)}`);
    const months = data.months || [];
    const series = data.series || {};

    if (!months.length) {
      trendEl.innerHTML = `<p class="text-xs text-mist/40">No trend data for this entity.</p>`;
      return;
    }

    const RISK_COLORS = {
      credit_growth: "#ff7a59",
      asset_quality: "#f1cf6a",
      capital_status: "#7cf0d7",
      regulatory_action: "#7c6aef",
      market_signal: "#4a9af5",
      rating_change: "#ff7a59",
      m_and_a: "#22c993",
    };

    const seriesKeys = Object.keys(series);
    if (!seriesKeys.length) {
      trendEl.innerHTML = `<p class="text-xs text-mist/40">No trend data for this entity.</p>`;
      return;
    }

    renderLineChart(trendEl, {
      series,
      xLabels: months,
      colors: seriesKeys.map((k) => RISK_COLORS[k] || "#9aa5b1"),
      height: 180,
    });
  } catch {
    trendEl.innerHTML = `<p class="text-xs text-flare/50">Failed to load trend data.</p>`;
  }
}

async function openEvidenceDrawer(riskSignalId) {
  openDrawer("Evidence Chain", `<div class="skeleton h-40 rounded-xl"></div>`);

  try {
    const data = await requestJson(`/api/v2/causation-path/${encodeURIComponent(riskSignalId)}`);
    openDrawer("Evidence Chain", `
      <div class="space-y-4">
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Risk Signal</p>
          <p class="mt-1 text-sm text-white">${data.signal?.type || riskSignalId}</p>
          <p class="mt-1 text-xs text-mist/50">${data.signal?.rationale || ""}</p>
          <span class="mt-1 inline-block rounded-full px-2 py-0.5 text-[9px] uppercase ${data.signal?.severity === "high" ? "bg-flare/15 text-flare" : data.signal?.severity === "medium" ? "bg-acid/15 text-acid" : "bg-cyan/15 text-cyan"}">${data.signal?.severity || "?"}</span>
        </div>
        ${data.event ? `
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Driving Event</p>
          <p class="mt-1 text-sm text-white">${data.event.summary || data.event.type}</p>
          <p class="mt-1 text-[10px] uppercase text-mist/40">${data.event.type}${data.event.time ? ` · ${data.event.time}` : ""}</p>
        </div>
        ` : ""}
        ${data.article ? `
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Source Article</p>
          <p class="mt-1 text-sm text-white">${data.article.title}</p>
          <p class="mt-1 text-[10px] text-mist/40">${data.article.source || ""} · ${data.article.published_at || ""}</p>
          ${data.article.url ? `<a href="${data.article.url}" target="_blank" rel="noopener noreferrer" class="mt-2 block text-xs text-cyan hover:underline">Open source article</a>` : ""}
        </div>
        ` : ""}
        ${data.entities?.length ? `
        <div>
          <p class="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-mist/45">Related Entities</p>
          <div class="flex flex-wrap gap-2">${data.entities.map((e) => `<span class="rounded-full bg-white/[0.04] px-2 py-1 text-[10px] text-mist/70">${e.name} · ${e.role || e.type}</span>`).join("")}</div>
        </div>
        ` : ""}
      </div>
    `);
  } catch (error) {
    openDrawer("Evidence Chain", `<p class="text-sm text-flare">${error.message}</p>`);
  }
}

async function openArticleDrawer(eventId) {
  openDrawer("Article Detail", `<div class="skeleton h-40 rounded-xl"></div>`);

  try {
    const detail = await requestJson(`/api/v2/news/${encodeURIComponent(eventId)}`);
    openDrawer(detail.article.title, `
      <div class="space-y-4">
        <div class="grid grid-cols-2 gap-3">
          <div class="rounded-xl bg-night/60 p-3">
            <p class="text-[10px] uppercase text-mist/40">Source</p>
            <p class="mt-1 text-sm text-white">${detail.article.source || "Unknown"}</p>
            <p class="mt-1 text-[10px] text-mist/40">${detail.article.published_at || ""}</p>
          </div>
          <div class="rounded-xl bg-night/60 p-3">
            <p class="text-[10px] uppercase text-mist/40">Sentiment</p>
            <p class="mt-1 text-sm text-white">${detail.article.sentiment ?? "n/a"}</p>
          </div>
        </div>
        ${detail.article.url ? `<a href="${detail.article.url}" target="_blank" rel="noopener noreferrer" class="block rounded-xl bg-night/60 px-4 py-3 text-sm text-cyan">Open source article</a>` : ""}
        <div>
          <p class="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-mist/45">Entities</p>
          <div class="flex flex-wrap gap-2">${detail.entities.map((entity) => `<span class="rounded-full bg-white/[0.04] px-2 py-1 text-[10px] text-mist/70">${entity.name} · ${entity.role || entity.type}</span>`).join("") || `<span class="text-sm text-mist/50">No entities linked.</span>`}</div>
        </div>
        <div>
          <p class="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-mist/45">Events</p>
          <div class="space-y-2">${detail.events.map((event) => `<div class="rounded-xl bg-night/50 p-3"><p class="text-sm text-white">${event.summary}</p><p class="mt-1 text-[10px] uppercase tracking-[0.16em] text-mist/40">${event.type}${event.time ? ` · ${event.time}` : ""}</p></div>`).join("") || `<p class="text-sm text-mist/50">No events linked.</p>`}</div>
        </div>
        <div>
          <p class="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-mist/45">Risk Signals</p>
          <div class="space-y-2">${detail.signals.map((signal) => `<div class="rounded-xl bg-night/50 p-3"><p class="text-sm text-white">${signal.type}</p><p class="mt-1 text-[10px] uppercase tracking-[0.16em] text-mist/40">${signal.severity} · ${signal.direction}</p><p class="mt-2 text-xs leading-5 text-mist/60">${signal.rationale || ""}</p></div>`).join("") || `<p class="text-sm text-mist/50">No risk signals derived from this article.</p>`}</div>
        </div>
      </div>
    `);
  } catch (error) {
    openDrawer("Article Detail", `<p class="text-sm text-flare">${error.message}</p>`);
  }
}
