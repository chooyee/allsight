import { requestJson, showError, state } from "../app.js";
import { openDrawer } from "../components/drawer.js";
import { renderMonthSelectors, getMonthRange } from "../components/month-picker.js";

let container = null;
let entities = [];
let currentEntityId = "";

const ROLE_OPTIONS = ["", "bank", "company", "regulator", "person"];
const RISK_TYPE_OPTIONS = ["", "credit_growth", "asset_quality", "capital_status", "regulatory_action", "m_and_a", "rating_change", "management_change", "market_signal"];

export function mount(el) {
  container = el;
  container.innerHTML = `
    <div class="space-y-5">
      <div>
        <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Causation Timeline</p>
        <h2 class="mt-2 font-display text-2xl font-semibold text-white">Entity → Event → Risk → Article</h2>
        <p class="mt-2 text-sm text-mist/55">This timeline follows the new graph model directly. Each row is derived from explicit links instead of the legacy impact-action-alert chain.</p>
      </div>

      <div class="flex flex-wrap items-end gap-3">
        <div class="grid gap-1.5">
          <span class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Role</span>
          <select id="timelineRole" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none">
            ${ROLE_OPTIONS.map((role) => `<option value="${role}">${role || "All roles"}</option>`).join("")}
          </select>
        </div>
        <div class="grid min-w-[260px] flex-1 gap-1.5">
          <span class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Entity</span>
          <select id="timelineEntity" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none"></select>
        </div>
        <div class="grid gap-1.5">
          <span class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Risk Type</span>
          <select id="timelineRiskType" class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none">
            ${RISK_TYPE_OPTIONS.map((t) => `<option value="${t}">${t ? t.replace(/_/g, " ") : "All types"}</option>`).join("")}
          </select>
        </div>
        <button id="loadTimelineBtn" class="cortex-action px-5 py-2 font-mono text-[11px] uppercase tracking-[0.2em] text-cyan">Load timeline</button>
      </div>

      <div id="timelineMonthPicker"></div>

      <div id="timelineSummary" class="hidden grid gap-3 sm:grid-cols-4"></div>
      <div id="timelineContent" class="cortex-card rounded-[1.75rem] p-5 text-sm text-mist/50">Choose an entity to trace its event and risk history.</div>
    </div>
  `;

  renderMonthSelectors(container.querySelector("#timelineMonthPicker"), {
    fromId: "tlFrom",
    toId: "tlTo",
    onChange: () => {
      const entityId = container.querySelector("#timelineEntity").value;
      if (entityId) loadTimeline(entityId);
    },
  });

  container.querySelector("#timelineRole").addEventListener("change", populateEntityOptions);
  container.querySelector("#timelineRiskType").addEventListener("change", () => {
    const entityId = container.querySelector("#timelineEntity").value;
    if (entityId) loadTimeline(entityId);
  });
  container.querySelector("#loadTimelineBtn").addEventListener("click", () => {
    const entityId = container.querySelector("#timelineEntity").value;
    if (entityId) loadTimeline(entityId);
  });

  loadEntities();
}

export function unmount() {
  container = null;
}

async function loadEntities() {
  try {
    entities = await requestJson("/api/entities");
    populateEntityOptions();
    const preselected = state.selectedEntity || entities[0]?.id || "";
    state.selectedEntity = null;
    if (preselected) {
      currentEntityId = preselected;
      container.querySelector("#timelineEntity").value = preselected;
      loadTimeline(preselected);
    }
  } catch (error) {
    showError(container, error.message, loadEntities);
  }
}

function populateEntityOptions() {
  const role = container.querySelector("#timelineRole").value;
  const select = container.querySelector("#timelineEntity");
  const filtered = entities.filter((entity) => !role || entity.role === role);

  select.innerHTML = filtered.length
    ? filtered.map((entity) => `<option value="${entity.id}">${entity.name} · ${entity.role || entity.type}</option>`).join("")
    : `<option value="">No entities found</option>`;

  if (currentEntityId && filtered.some((entity) => entity.id === currentEntityId)) {
    select.value = currentEntityId;
  }
}

async function loadTimeline(entityId) {
  currentEntityId = entityId;
  const target = container.querySelector("#timelineContent");
  target.innerHTML = `<div class="grid gap-3"><div class="skeleton h-10 w-48"></div><div class="skeleton h-28"></div><div class="skeleton h-28"></div></div>`;

  try {
    const { from, to } = getMonthRange(container, { fromId: "tlFrom", toId: "tlTo" });
    const riskType = container.querySelector("#timelineRiskType")?.value || "";
    const qs = new URLSearchParams();
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    if (riskType) qs.set("type", riskType);
    const suffix = qs.toString() ? `?${qs}` : "";

    const data = await requestJson(`/api/v2/causation/${encodeURIComponent(entityId)}${suffix}`);
    renderSummary(data);
    renderTimeline(data);
  } catch (error) {
    showError(target, error.message, () => loadTimeline(entityId));
  }
}

function renderSummary(data) {
  const target = container.querySelector("#timelineSummary");
  target.classList.remove("hidden");
  const metrics = [
    { label: "Events", value: data.events?.length || 0, color: "text-flare" },
    { label: "Risk Signals", value: data.risks?.length || 0, color: "text-acid" },
    { label: "Articles", value: data.articles?.length || 0, color: "text-cyan" },
    { label: "Links", value: data.chain?.length || 0, color: "text-mist" },
  ];

  target.innerHTML = metrics.map((metric) => `
    <div class="cortex-card rounded-xl p-3 text-center">
      <p class="text-[10px] uppercase text-mist/40">${metric.label}</p>
      <p class="mt-1 font-display text-2xl ${metric.color}">${metric.value}</p>
    </div>
  `).join("");
}

function renderTimeline(data) {
  const target = container.querySelector("#timelineContent");
  const sections = [
    {
      title: "Events",
      items: (data.events || []).map((event) => ({
        id: event.id,
        label: event.summary || event.type,
        meta: `${event.type}${event.month_id ? ` · ${event.month_id}` : ""}`,
        body: event.article_title || event.article_source || "Graph event",
        drawer: renderJsonDrawer(event),
      })),
    },
    {
      title: "Risk Signals",
      items: (data.risks || []).map((risk) => ({
        id: risk.id,
        label: risk.type,
        meta: `${risk.severity} · ${risk.month_id || risk.time || "undated"}`,
        body: risk.rationale || "No rationale recorded.",
        drawer: renderJsonDrawer(risk),
      })),
    },
    {
      title: "Articles",
      items: (data.articles || []).map((article) => ({
        id: article.id,
        label: article.title,
        meta: `${article.source || "source unknown"}${article.published_at ? ` · ${article.published_at}` : ""}`,
        body: article.url || "Stored article node",
        drawer: renderJsonDrawer(article),
      })),
    },
  ];

  target.innerHTML = `
    <div class="space-y-5">
      <div class="flex items-center gap-3">
        <span class="inline-block h-3 w-3 rounded-sm bg-cyan"></span>
        <h3 class="font-display text-xl text-white">${data.entity?.label || "Entity"}</h3>
        <span class="font-mono text-[10px] uppercase tracking-[0.18em] text-mist/40">${data.entity?.role || data.entity?.type || "entity"}</span>
      </div>
      ${sections.map((section) => renderLane(section)).join("")}
      ${renderLinks(data.chain || [])}
    </div>
  `;

  target.querySelectorAll("[data-drawer-section]").forEach((button) => {
    button.addEventListener("click", () => {
      const section = button.dataset.drawerSection;
      const itemId = button.dataset.itemId;
      const matchedSection = sections.find((entry) => entry.title === section);
      const matchedItem = matchedSection?.items.find((item) => item.id === itemId);
      if (matchedItem) {
        openDrawer(matchedItem.label, matchedItem.drawer);
      }
    });
  });
}

function renderLane(section) {
  return `
    <div>
      <div class="mb-3 flex items-center gap-2">
        <span class="inline-block h-2.5 w-2.5 rounded-full bg-flare"></span>
        <p class="font-mono text-[10px] uppercase tracking-[0.22em] text-mist/45">${section.title}</p>
      </div>
      <div class="flex gap-3 overflow-x-auto pb-2 scrollbar-thin">
        ${section.items.length ? section.items.map((item) => `
          <button type="button" class="min-w-[250px] rounded-xl bg-night/45 p-4 text-left hover:bg-night/60" data-drawer-section="${section.title}" data-item-id="${item.id}">
            <p class="text-sm text-white">${item.label}</p>
            <p class="mt-1 text-[10px] uppercase tracking-[0.16em] text-mist/40">${item.meta}</p>
            <p class="mt-3 line-clamp-3 text-xs leading-5 text-mist/60">${item.body}</p>
          </button>
        `).join("") : `<div class="rounded-xl bg-night/35 px-4 py-3 text-sm text-mist/45">No ${section.title.toLowerCase()} linked to this entity.</div>`}
      </div>
    </div>
  `;
}

function renderLinks(links) {
  if (!links.length) {
    return `<div class="rounded-xl bg-night/35 p-4 text-sm text-mist/45">No explicit causation links available.</div>`;
  }

  return `
    <div class="rounded-xl bg-night/35 p-4">
      <p class="mb-3 font-mono text-[10px] uppercase tracking-[0.2em] text-mist/45">Graph Links</p>
      <div class="grid gap-2">
        ${links.slice(0, 16).map((link) => `
          <div class="flex items-center gap-2 text-xs text-mist/60">
            <span class="truncate text-white/85">${link.from}</span>
            <span class="rounded-full bg-white/[0.04] px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-mist/45">${link.relationship}</span>
            <span class="truncate text-white/85">${link.to}</span>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function renderJsonDrawer(payload) {
  return `<pre class="max-h-[28rem] overflow-auto rounded-xl bg-night/80 p-3 text-[11px] leading-5 text-mist/60">${escapeHtml(JSON.stringify(payload, null, 2))}</pre>`;
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}