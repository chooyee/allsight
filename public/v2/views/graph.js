import { emit, requestJson, showError } from "../app.js";
import { openDrawer } from "../components/drawer.js";

let container = null;
let cy = null;

const TYPE_COLOR = {
  Entity: "#7c6aef",
  Event: "#ff7a59",
  RiskSignal: "#f1cf6a",
  Article: "#22c993",
  Sector: "#4a9af5",
  Month: "#9aa5b1",
  Year: "#9aa5b1",
  EmbeddingPointer: "#9aa5b1",
};

export function mount(el) {
  container = el;
  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Graph Intelligence</p>
          <h2 class="mt-2 font-display text-2xl font-semibold text-white">Knowledge Graph Explorer</h2>
          <p class="mt-2 max-w-3xl text-sm text-mist/55">Explore the new graph directly: entities, events, risk signals, articles, and time nodes. Focus on a single entity when you want a smaller subgraph.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <input id="graphSearch" type="text" placeholder="Search visible nodes..." class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none w-64" />
          <select id="graphLayout" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none">
            <option value="cose">Force</option>
            <option value="concentric">Concentric</option>
            <option value="breadthfirst">Hierarchical</option>
            <option value="circle">Circle</option>
          </select>
          <button id="reloadGraphBtn" class="cortex-action px-4 py-2 font-mono text-[11px] uppercase tracking-[0.2em] text-cyan">Reload</button>
        </div>
      </div>

      <div class="grid gap-4 xl:grid-cols-[1fr_280px]">
        <div class="cortex-card rounded-[1.75rem] p-3">
          <div id="cyContainer" class="graph-stage rounded-[1.4rem]" style="height:calc(100vh - 210px); min-height:540px"></div>
        </div>

        <div class="space-y-3">
          <div class="cortex-card rounded-[1.5rem] p-4">
            <p class="mb-3 font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Focused Exploration</p>
            <div class="grid gap-3">
              <select id="graphEntity" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none"></select>
              <select id="graphDepth" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none">
                <option value="1">Depth 1</option>
                <option value="2" selected>Depth 2</option>
              </select>
              <button id="focusEntityBtn" class="cortex-action px-4 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-cyan">Explore Entity</button>
              <button id="fullGraphBtn" class="cortex-action px-4 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-mist">Load Full Graph</button>
            </div>
          </div>

          <div class="cortex-card rounded-[1.5rem] p-4">
            <p class="mb-3 font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Node Filters</p>
            <div id="typeFilters" class="grid gap-2"></div>
          </div>

          <div class="cortex-card rounded-[1.5rem] p-4">
            <p class="mb-3 font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Inspector</p>
            <div id="graphInspector" class="text-sm text-mist/55">Click a node to inspect it.</div>
          </div>
        </div>
      </div>
    </div>
  `;

  wireControls();
  loadEntityOptions().then(() => loadGraph());
}

export function unmount() {
  if (cy) {
    cy.destroy();
    cy = null;
  }
  container = null;
}

async function loadEntityOptions() {
  const entities = await requestJson("/api/entities");
  const select = container.querySelector("#graphEntity");
  select.innerHTML = entities.length
    ? entities.map((entity) => `<option value="${entity.id}">${entity.name} · ${entity.role || entity.type}</option>`).join("")
    : `<option value="">No entities found</option>`;
}

function wireControls() {
  container.querySelector("#graphSearch").addEventListener("input", applySearch);
  container.querySelector("#graphLayout").addEventListener("change", () => {
    cy?.layout({ name: container.querySelector("#graphLayout").value, animate: true, animationDuration: 350, padding: 36 }).run();
  });
  container.querySelector("#reloadGraphBtn").addEventListener("click", () => loadGraph());
  container.querySelector("#focusEntityBtn").addEventListener("click", () => {
    const entityId = container.querySelector("#graphEntity").value;
    const depth = container.querySelector("#graphDepth").value;
    if (entityId) {
      loadGraph(`/api/graph/explore?entry=entity&id=${encodeURIComponent(entityId)}&depth=${depth}`);
    }
  });
  container.querySelector("#fullGraphBtn").addEventListener("click", () => loadGraph());
}

async function loadGraph(url = "/api/dashboard/graph") {
  try {
    const graph = await requestJson(url);
    renderTypeFilters(graph.nodes || []);
    renderGraph(graph);
  } catch (error) {
    showError(container.querySelector("#cyContainer"), error.message, () => loadGraph(url));
  }
}

function renderTypeFilters(nodes) {
  const types = [...new Set((nodes || []).map((node) => node.type))].sort();
  const target = container.querySelector("#typeFilters");
  target.innerHTML = types.map((type) => `
    <label class="flex items-center gap-2 text-sm text-mist/75">
      <input type="checkbox" data-node-type="${type}" checked class="accent-cyan" />
      <span class="inline-block h-3 w-3 rounded-sm" style="background:${TYPE_COLOR[type] || "#9aa5b1"}"></span>
      <span>${type}</span>
    </label>
  `).join("");

  target.querySelectorAll("[data-node-type]").forEach((checkbox) => {
    checkbox.addEventListener("change", applyTypeFilters);
  });
}

function renderGraph(graph) {
  const elements = [
    ...(graph.nodes || []).map((node) => ({ data: { id: node.id, label: node.label, type: node.type, payload: node.data || node.meta || {} } })),
    ...(graph.edges || []).map((edge) => ({ data: { id: edge.id, source: edge.source, target: edge.target, type: edge.type } })),
  ];

  if (cy) cy.destroy();
  cy = window.cytoscape({
    container: container.querySelector("#cyContainer"),
    elements,
    layout: { name: container.querySelector("#graphLayout").value, animate: false, padding: 36 },
    style: [
      {
        selector: "node",
        style: {
          label: "data(label)",
          color: "#edf0f7",
          "font-size": 11,
          "text-wrap": "wrap",
          "text-max-width": 92,
          width: 28,
          height: 28,
          "background-color": "#9aa5b1",
          "border-width": 2,
          "border-color": "rgba(255,255,255,0.12)",
        },
      },
      ...Object.entries(TYPE_COLOR).map(([type, color]) => ({
        selector: `node[type = "${type}"]`,
        style: { "background-color": color },
      })),
      { selector: 'node[type = "Event"], node[type = "Article"]', style: { shape: "round-rectangle", width: 40, height: 32 } },
      { selector: 'node[type = "RiskSignal"]', style: { shape: "diamond", width: 34, height: 34 } },
      { selector: 'node[type = "Month"], node[type = "Year"]', style: { shape: "hexagon" } },
      { selector: "node.dimmed", style: { opacity: 0.18 } },
      { selector: "node.highlight", style: { "border-color": "#7cf0d7", "border-width": 4 } },
      { selector: "edge", style: { width: 2, "line-color": "rgba(124,106,239,0.42)", opacity: 0.82, "curve-style": "bezier" } },
      { selector: "edge.dimmed", style: { opacity: 0.08 } },
    ],
  });

  cy.on("tap", "node", (event) => renderInspector(event.target.data()));
  cy.on("cxttap", "node", (event) => {
    const data = event.target.data();
    if (data.type === "Entity") {
      emit("navigate", { hash: "#/timeline", entity: data.id });
    }
  });

  applyTypeFilters();
  applySearch();
}

function applyTypeFilters() {
  if (!cy) return;
  const hidden = new Set(
    [...container.querySelectorAll("#typeFilters input:not(:checked)")].map((input) => input.dataset.nodeType)
  );

  cy.batch(() => {
    cy.nodes().forEach((node) => {
      node.style("display", hidden.has(node.data("type")) ? "none" : "element");
    });
    cy.edges().forEach((edge) => {
      const visible = edge.source().style("display") !== "none" && edge.target().style("display") !== "none";
      edge.style("display", visible ? "element" : "none");
    });
  });
}

function applySearch() {
  if (!cy) return;
  const query = container.querySelector("#graphSearch").value.trim().toLowerCase();
  cy.batch(() => {
    cy.nodes().removeClass("highlight dimmed");
    cy.edges().removeClass("dimmed");

    if (!query) return;

    cy.nodes().forEach((node) => {
      const label = String(node.data("label") || "").toLowerCase();
      if (label.includes(query)) {
        node.addClass("highlight");
      } else {
        node.addClass("dimmed");
      }
    });

    cy.edges().addClass("dimmed");
    cy.nodes(".highlight").connectedEdges().removeClass("dimmed");
  });
}

function renderInspector(data) {
  const target = container.querySelector("#graphInspector");
  target.innerHTML = `
    <div class="space-y-3">
      <div>
        <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/45">${data.type}</p>
        <h3 class="mt-1 text-base text-white">${data.label || data.id}</h3>
      </div>
      <div class="flex flex-wrap gap-2">
        ${data.type === "Entity" ? `<button id="inspectorTimelineBtn" class="cortex-action px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-cyan">Timeline</button>` : ""}
        <button id="inspectorDetailBtn" class="cortex-action px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-mist">Raw Detail</button>
      </div>
      <pre class="max-h-64 overflow-auto rounded-xl bg-night/80 p-3 text-[11px] leading-5 text-mist/60">${escapeHtml(JSON.stringify({ id: data.id, type: data.type, ...data.payload }, null, 2))}</pre>
    </div>
  `;

  target.querySelector("#inspectorDetailBtn")?.addEventListener("click", () => {
    openDrawer(data.label || data.id, `<pre class="max-h-[28rem] overflow-auto rounded-xl bg-night/80 p-3 text-[11px] leading-5 text-mist/60">${escapeHtml(JSON.stringify({ id: data.id, type: data.type, ...data.payload }, null, 2))}</pre>`);
  });
  target.querySelector("#inspectorTimelineBtn")?.addEventListener("click", () => {
    emit("navigate", { hash: "#/timeline", entity: data.id });
  });
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}