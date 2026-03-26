import { requestJson, cardClass, showLoading, showError, emit, state } from "../app.js";
import { openDrawer } from "../components/drawer.js";

let cy = null;
let container = null;
let autocompleteItems = [];

const AUTOCOMPLETE_TYPES = new Set(["institution", "borrower", "article-person", "article-company"]);

const NODE_TYPES = [
  { type: "institution", label: "Institution", color: "#7c6aef", shape: "ellipse" },
  { type: "borrower", label: "Borrower", color: "#22c993", shape: "ellipse" },
  { type: "sector", label: "Sector", color: "#f5a623", shape: "ellipse" },
  { type: "news", label: "News Event", color: "#f5516b", shape: "round-rectangle" },
  { type: "article-action", label: "Article Action", color: "#f5a623", shape: "round-rectangle" },
  { type: "impact", label: "Impact", color: "#4a9af5", shape: "diamond" },
  { type: "article-risk-signal", label: "Article Risk", color: "#ffd166", shape: "tag" },
  { type: "article-consequence", label: "Consequence", color: "#ff8f66", shape: "hexagon" },
  { type: "alert", label: "Alert", color: "#ff4d6d", shape: "hexagon" },
  { type: "signal", label: "Signal", color: "#ffd166", shape: "tag" },
  { type: "memory-pointer", label: "Memory Ptr", color: "#9aa5b1", shape: "rectangle" },
  { type: "personnel", label: "Personnel", color: "#e066ff", shape: "ellipse" },
  { type: "partner", label: "Partner", color: "#66ccff", shape: "round-rectangle" },
  { type: "subsidiary", label: "Subsidiary", color: "#ff9966", shape: "round-triangle" },
  { type: "osint-event", label: "OSINT Event", color: "#99ff66", shape: "star" },
  { type: "article-person", label: "Person (News)", color: "#cc88ff", shape: "ellipse" },
  { type: "article-company", label: "Company (News)", color: "#88ddff", shape: "round-rectangle" },
];

const LAYOUTS = [
  { name: "cose", label: "Force (COSE)" },
  { name: "concentric", label: "Concentric" },
  { name: "breadthfirst", label: "Hierarchical" },
  { name: "circle", label: "Circle" },
  { name: "grid", label: "Grid" },
];

const hiddenTypes = new Set(["memory-pointer"]);

function buildCyStyle() {
  return [
    { selector: "node", style: { label: "data(label)", color: "#edf0f7", "font-size": 11, "font-family": "IBM Plex Sans", "text-wrap": "wrap", "text-max-width": 92, "text-valign": "bottom", "text-margin-y": 10, width: 30, height: 30, "background-color": "#7c6aef", "border-width": 2, "border-color": "rgba(124, 106, 239, 0.4)" } },
    { selector: "node.borrower", style: { "background-color": "#22c993" } },
    { selector: "node.sector", style: { "background-color": "#f5a623" } },
    { selector: "node.news", style: { "background-color": "#f5516b", shape: "round-rectangle", width: 40, height: 36 } },
    { selector: "node.article-action", style: { "background-color": "#f5a623", shape: "round-rectangle", width: 42, height: 30 } },
    { selector: "node.impact", style: { "background-color": "#4a9af5", shape: "diamond", width: 36, height: 36 } },
    { selector: "node.article-risk-signal", style: { "background-color": "#ffd166", shape: "tag", width: 36, height: 30 } },
    { selector: "node.article-consequence", style: { "background-color": "#ff8f66", shape: "hexagon", width: 38, height: 34 } },
    { selector: "node.alert", style: { "background-color": "#ff4d6d", shape: "hexagon", width: 40, height: 40 } },
    { selector: "node.signal", style: { "background-color": "#ffd166", shape: "tag", width: 34, height: 30 } },
    { selector: "node.memory-pointer", style: { "background-color": "#9aa5b1", shape: "rectangle", width: 42, height: 26 } },
    { selector: "node.personnel", style: { "background-color": "#e066ff", shape: "ellipse", width: 28, height: 28 } },
    { selector: "node.partner", style: { "background-color": "#66ccff", shape: "round-rectangle", width: 34, height: 30 } },
    { selector: "node.subsidiary", style: { "background-color": "#ff9966", shape: "round-triangle", width: 32, height: 32 } },
    { selector: "node.osint-event", style: { "background-color": "#99ff66", shape: "star", width: 32, height: 32 } },
    { selector: "node.article-person", style: { "background-color": "#cc88ff", shape: "ellipse", width: 26, height: 26 } },
    { selector: "node.article-company", style: { "background-color": "#88ddff", shape: "round-rectangle", width: 34, height: 28 } },
    { selector: "node.highlight", style: { "border-color": "#7cf0d7", "border-width": 4, "z-index": 10 } },
    { selector: "node.dimmed", style: { opacity: 0.15 } },
    { selector: "edge", style: { width: 2, "line-color": "rgba(124, 106, 239, 0.4)", "target-arrow-color": "rgba(124, 106, 239, 0.4)", "curve-style": "bezier", opacity: 0.9 } },
    { selector: "edge.bank-borrower", style: { "line-color": "rgba(124, 106, 239, 0.65)", width: 3 } },
    { selector: "edge.bank-sector", style: { "line-color": "rgba(34, 201, 147, 0.55)" } },
    { selector: "edge.borrower-news", style: { "line-color": "rgba(245, 81, 107, 0.55)" } },
    { selector: "edge.news-sector", style: { "line-color": "rgba(245, 166, 35, 0.55)", "line-style": "dashed" } },
    { selector: "edge.article-action-borrower, edge.article-action-person, edge.article-action-company", style: { "line-color": "rgba(245, 166, 35, 0.65)", width: 2 } },
    { selector: "edge.article-action-risk", style: { "line-color": "rgba(255, 209, 102, 0.75)", width: 2 } },
    { selector: "edge.impact-borrower, edge.impact-institution", style: { "line-color": "rgba(74, 154, 245, 0.4)", "line-style": "dotted" } },
    { selector: "edge.impact-person", style: { "line-color": "rgba(204, 136, 255, 0.6)", "line-style": "dotted", width: 2 } },
    { selector: "edge.impact-company", style: { "line-color": "rgba(136, 221, 255, 0.6)", "line-style": "dotted", width: 2 } },
    { selector: "edge.impact-consequence", style: { "line-color": "rgba(255, 143, 102, 0.6)", width: 2 } },
    { selector: "edge.article-risk-borrower, edge.article-risk-person, edge.article-risk-company", style: { "line-color": "rgba(255, 209, 102, 0.65)", width: 2 } },
    { selector: "edge.article-risk-impact", style: { "line-color": "rgba(74, 154, 245, 0.55)", width: 2 } },
    { selector: "edge.borrower-signal", style: { "line-color": "rgba(255, 209, 102, 0.75)", width: 2 } },
    { selector: "edge.signal-news", style: { "line-color": "rgba(255, 209, 102, 0.5)", "line-style": "dashed" } },
    { selector: "edge.bank-alert", style: { "line-color": "rgba(255, 77, 109, 0.75)", width: 3 } },
    { selector: "edge.alert-borrower, edge.alert-news", style: { "line-color": "rgba(255, 77, 109, 0.5)", "line-style": "dotted" } },
    { selector: "edge.news-pointer", style: { "line-color": "rgba(154, 165, 177, 0.6)", "line-style": "dashed", width: 2 } },
    { selector: "edge.bank-personnel", style: { "line-color": "rgba(224, 102, 255, 0.55)" } },
    { selector: "edge.bank-partner", style: { "line-color": "rgba(102, 204, 255, 0.55)" } },
    { selector: "edge.bank-subsidiary", style: { "line-color": "rgba(255, 153, 102, 0.55)" } },
    { selector: "edge.bank-osint-event", style: { "line-color": "rgba(153, 255, 102, 0.55)", "line-style": "dashed" } },
    { selector: "edge.news-article-person", style: { "line-color": "rgba(204, 136, 255, 0.55)", "line-style": "dashed" } },
    { selector: "edge.news-article-company", style: { "line-color": "rgba(136, 221, 255, 0.55)", "line-style": "dashed" } },
    { selector: "edge.dimmed", style: { opacity: 0.08 } },
    { selector: ":selected", style: { "border-color": "#a394ff", "border-width": 4 } },
  ];
}

function toCyElements(graph) {
  const nodes = graph.nodes
    .filter((n) => !hiddenTypes.has(n.type))
    .map((n) => ({ data: { id: n.id, label: n.label, type: n.type, ...n.meta }, classes: n.type }));
  const visibleIds = new Set(nodes.map((n) => n.data.id));
  const edges = graph.edges
    .filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target))
    .map((e) => ({ data: { id: e.id, source: e.source, target: e.target, type: e.type, ...e }, classes: e.type }));
  return [...nodes, ...edges];
}

function applyFilters() {
  if (!cy) return;
  cy.batch(() => {
    cy.nodes().forEach((node) => {
      const type = node.data("type");
      if (hiddenTypes.has(type)) node.style("display", "none");
      else node.style("display", "element");
    });
    cy.edges().forEach((edge) => {
      const src = edge.source();
      const tgt = edge.target();
      if (src.style("display") === "none" || tgt.style("display") === "none") edge.style("display", "none");
      else edge.style("display", "element");
    });
  });
}

function searchNodes(query) {
  if (!cy) return;
  const q = query.toLowerCase().trim();
  cy.batch(() => {
    if (!q) {
      cy.nodes().removeClass("highlight dimmed");
      cy.edges().removeClass("dimmed");
      return;
    }
    cy.nodes().forEach((node) => {
      const label = (node.data("label") || "").toLowerCase();
      if (label.includes(q)) {
        node.addClass("highlight").removeClass("dimmed");
      } else {
        node.addClass("dimmed").removeClass("highlight");
      }
    });
    cy.edges().addClass("dimmed");
    cy.nodes(".highlight").connectedEdges().removeClass("dimmed");
  });
}

function autocompleteLabel(type) {
  switch (type) {
    case "institution":
      return "Institution";
    case "borrower":
      return "Borrower";
    case "article-person":
      return "Person";
    case "article-company":
      return "Company";
    default:
      return type;
  }
}

function buildAutocompleteItems(graph) {
  return (graph.nodes || [])
    .filter((node) => AUTOCOMPLETE_TYPES.has(node.type))
    .map((node) => ({
      id: node.id,
      label: node.label || node.meta?.name || node.id,
      type: node.type,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function getAutocompleteMatches(query) {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  return autocompleteItems
    .filter((item) => item.label.toLowerCase().includes(q))
    .slice(0, 8);
}

function renderAutocomplete(query) {
  const panel = container?.querySelector("#graphAutocomplete");
  if (!panel) return;

  const matches = getAutocompleteMatches(query);
  if (!matches.length) {
    panel.innerHTML = "";
    panel.classList.add("hidden");
    return;
  }

  panel.innerHTML = matches.map((item) => `
    <button
      type="button"
      class="graph-autocomplete-item flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-white/[0.04]"
      data-node-id="${item.id}"
      data-node-label="${item.label}"
    >
      <span class="truncate text-sm text-white">${item.label}</span>
      <span class="shrink-0 rounded-full bg-white/[0.04] px-2 py-0.5 text-[9px] uppercase text-mist/60">${autocompleteLabel(item.type)}</span>
    </button>
  `).join("");
  panel.classList.remove("hidden");

  panel.querySelectorAll("[data-node-id]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = container.querySelector("#graphSearch");
      if (input) input.value = button.dataset.nodeLabel || "";
      focusNode(button.dataset.nodeId);
      panel.innerHTML = "";
      panel.classList.add("hidden");
    });
  });
}

function focusNode(nodeId) {
  if (!cy) return;
  const node = cy.getElementById(nodeId);
  if (!node || node.empty()) return;
  cy.elements().removeClass("highlight dimmed");
  node.addClass("highlight");
  node.connectedEdges().removeClass("dimmed");
  cy.animate({ fit: { eles: node.closedNeighborhood(), padding: 80 }, duration: 350 });
  renderInspector(node.data());
}

export function mount(el) {
  container = el;
  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Graph Intelligence</p>
          <h2 class="mt-2 font-display text-2xl font-semibold text-white">Knowledge Graph Explorer</h2>
        </div>
        <div class="flex flex-wrap gap-2">
          <div class="relative">
            <input id="graphSearch" type="text" placeholder="Search nodes..." autocomplete="off" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none w-56" />
            <div id="graphAutocomplete" class="absolute left-0 right-0 top-full z-20 mt-2 hidden overflow-hidden rounded-xl border border-line bg-dusk/95 shadow-xl backdrop-blur"></div>
          </div>
          <select id="layoutSelect" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none cursor-pointer">
            ${LAYOUTS.map((l) => `<option value="${l.name}">${l.label}</option>`).join("")}
          </select>
          <button id="fitBtn" class="cortex-action px-4 py-2 font-mono text-[11px] uppercase tracking-[0.2em] text-mist">Fit</button>
          <button id="reloadBtn" class="cortex-action px-4 py-2 font-mono text-[11px] uppercase tracking-[0.2em] text-cyan">Reload</button>
        </div>
      </div>

      <div class="grid gap-4 xl:grid-cols-[1fr_260px]">
        <div class="cortex-card rounded-[1.75rem] p-3">
          <div id="cyContainer" class="graph-stage rounded-[1.4rem]" style="height:calc(100vh - 220px); min-height:500px"></div>
        </div>

        <div class="space-y-3">
          <!-- Filters -->
          <div class="cortex-card rounded-[1.5rem] p-4">
            <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70 mb-3">Node Filters</p>
            <div class="grid gap-2">
              ${NODE_TYPES.map((nt) => `
                <label class="flex items-center gap-2 cursor-pointer text-sm">
                  <input type="checkbox" data-filter="${nt.type}" ${hiddenTypes.has(nt.type) ? "" : "checked"} class="accent-cyan" />
                  <span class="inline-block h-3 w-3 rounded-sm" style="background:${nt.color}"></span>
                  <span class="text-mist/80">${nt.label}</span>
                </label>
              `).join("")}
            </div>
          </div>

          <!-- Legend -->
          <div class="cortex-card rounded-[1.5rem] p-4">
            <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70 mb-3">Legend</p>
            <div class="grid gap-1.5 text-xs text-mist/60">
              <div class="flex items-center gap-2"><span class="h-0.5 w-4 bg-[rgba(124,106,239,0.65)]"></span> Exposure</div>
              <div class="flex items-center gap-2"><span class="h-0.5 w-4 bg-[rgba(245,81,107,0.55)]"></span> News mention</div>
              <div class="flex items-center gap-2"><span class="h-0.5 w-4 bg-[rgba(74,154,245,0.65)]"></span> Impact link</div>
              <div class="flex items-center gap-2"><span class="h-0.5 w-4 bg-[rgba(255,77,109,0.75)]"></span> Alert link</div>
              <div class="flex items-center gap-2"><span class="h-0.5 w-4 bg-[rgba(255,209,102,0.75)]"></span> Signal link</div>
              <div class="flex items-center gap-2"><span class="h-0.5 w-4 bg-[rgba(245,166,35,0.55)] border-dashed border border-[rgba(245,166,35,0.55)]"></span> Sector impact</div>
            </div>
          </div>

          <!-- Inspector -->
          <div class="cortex-card rounded-[1.5rem] p-4">
            <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70 mb-3">Inspector</p>
            <div id="graphInspector" class="text-sm text-mist/60">Click a node to inspect.</div>
          </div>
        </div>
      </div>
    </div>
  `;

  loadGraph();
  wireControls();
}

async function loadGraph() {
  const cyContainer = container.querySelector("#cyContainer");
  try {
    const graph = await requestJson("/api/dashboard/graph");
    autocompleteItems = buildAutocompleteItems(graph);
    const elements = toCyElements(graph);

    if (cy) cy.destroy();
    cy = window.cytoscape({
      container: cyContainer,
      elements,
      layout: { name: "cose", animate: false, padding: 36 },
      style: buildCyStyle(),
    });

    cy.on("tap", "node", (e) => {
      const data = e.target.data();
      renderInspector(data);
    });

    cy.on("cxttap", "node", (e) => {
      const data = e.target.data();
      if (data.type === "borrower" || data.type === "institution") {
        emit("navigate", { hash: "#/timeline", entity: data.id });
      }
    });

    applyFilters();
  } catch (error) {
    showError(cyContainer, error.message, loadGraph);
  }
}

function renderInspector(data) {
  const inspector = container.querySelector("#graphInspector");
  const type = data.type || "unknown";
  inspector.innerHTML = `
    <div class="space-y-2">
      <div class="flex items-center gap-2">
        <span class="inline-block h-3 w-3 rounded-sm" style="background:${NODE_TYPES.find((n) => n.type === type)?.color || "#666"}"></span>
        <span class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50">${type}</span>
      </div>
      <h4 class="font-display text-base text-white">${data.label || data.id}</h4>
      <div class="flex flex-wrap gap-1.5 mt-2">
        ${data.type === "borrower" || data.type === "institution" ? `
          <button class="cortex-action px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-cyan" onclick="location.hash='#/timeline'">Causation</button>
          <button class="cortex-action px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-acid view-detail-btn">Detail</button>
        ` : ""}
      </div>
      <pre class="mt-2 rounded-xl bg-night/80 p-2.5 text-[11px] leading-5 text-mist/50 overflow-x-auto max-h-48 scrollbar-thin">${JSON.stringify(data, null, 2)}</pre>
    </div>
  `;

  const detailBtn = inspector.querySelector(".view-detail-btn");
  if (detailBtn) {
    detailBtn.addEventListener("click", () => {
      openDrawer(data.label || data.id, `<pre class="text-xs leading-5 text-mist/70">${JSON.stringify(data, null, 2)}</pre>`);
    });
  }
}

function wireControls() {
  container.querySelector("#fitBtn").addEventListener("click", () => cy?.fit());

  container.querySelector("#reloadBtn").addEventListener("click", () => {
    state.cache.delete("/api/dashboard/graph");
    loadGraph();
  });

  container.querySelector("#layoutSelect").addEventListener("change", (e) => {
    const name = e.target.value;
    cy?.layout({ name, animate: true, animationDuration: 400, padding: 36 }).run();
  });

  container.querySelector("#graphSearch").addEventListener("input", (e) => {
    searchNodes(e.target.value);
    renderAutocomplete(e.target.value);
  });

  container.querySelector("#graphSearch").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const firstMatch = getAutocompleteMatches(e.target.value)[0];
    if (!firstMatch) return;
    e.preventDefault();
    e.target.value = firstMatch.label;
    focusNode(firstMatch.id);
    const panel = container.querySelector("#graphAutocomplete");
    panel.innerHTML = "";
    panel.classList.add("hidden");
  });

  container.querySelector("#graphSearch").addEventListener("blur", () => {
    window.setTimeout(() => {
      const panel = container?.querySelector("#graphAutocomplete");
      if (!panel) return;
      panel.innerHTML = "";
      panel.classList.add("hidden");
    }, 120);
  });

  container.querySelectorAll("[data-filter]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const type = cb.dataset.filter;
      if (cb.checked) hiddenTypes.delete(type);
      else hiddenTypes.add(type);
      applyFilters();
    });
  });
}

export function unmount() {
  if (cy) { cy.destroy(); cy = null; }
  container = null;
}
