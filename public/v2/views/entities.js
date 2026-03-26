import { requestJson, cardClass, formatExposure, showLoading, showError, showEmpty, emit, state } from "../app.js";
import { openDrawer } from "../components/drawer.js";

let container = null;
let miniCy = null;

function renderImpactLinks(label, items = [], accentClass = "text-mist/60") {
  if (!items.length) return "";
  return `
    <div class="mt-2">
      <p class="text-[10px] text-mist/40">${label}</p>
      <div class="mt-1 flex flex-wrap gap-1.5">
        ${items.map((item) => `
          <span class="rounded-full bg-white/[0.04] px-2 py-0.5 text-[10px] ${accentClass}">
            ${item.name}${item.role ? ` · ${item.role}` : ""}
          </span>
        `).join("")}
      </div>
    </div>
  `;
}

export function mount(el) {
  container = el;
  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Entity Map</p>
          <h2 class="mt-2 font-display text-2xl font-semibold text-white">Banks, Borrowers &amp; Sectors</h2>
        </div>
        <input id="entitySearch" type="text" placeholder="Search entities..." class="cortex-input rounded-xl px-4 py-2 text-sm text-white outline-none w-56" />
      </div>

      <div class="grid gap-5 xl:grid-cols-[380px_1fr]">
        <!-- Entity Tree -->
        <div class="cortex-card rounded-[1.75rem] p-4 overflow-y-auto scrollbar-thin" style="max-height:calc(100vh - 200px)">
          <div id="entityTree" class="space-y-4">Loading...</div>
        </div>

        <!-- Mini Graph + Detail -->
        <div class="space-y-4">
          <div class="cortex-card rounded-[1.75rem] p-3">
            <div id="miniGraph" class="graph-stage rounded-[1.4rem]" style="height:400px"></div>
          </div>
          <div id="entityDetail" class="cortex-card rounded-[1.75rem] p-4">
            <p class="text-sm text-mist/50">Select an entity to see its relationships.</p>
          </div>
        </div>
      </div>
    </div>
  `;

  loadEntities();
  container.querySelector("#entitySearch").addEventListener("input", filterTree);
}

export function unmount() {
  if (miniCy) { miniCy.destroy(); miniCy = null; }
  container = null;
}

async function loadEntities() {
  const tree = container.querySelector("#entityTree");
  try {
    const summary = await requestJson("/api/dashboard/summary");
    renderTree(summary);

    // If there's a pre-selected entity from cross-view navigation, select it
    if (state.selectedEntity) {
      selectEntity(state.selectedEntity);
      state.selectedEntity = null;
    }
  } catch (err) {
    tree.innerHTML = `<p class="text-sm text-flare">${err.message}</p>`;
  }
}

function renderTree(summary) {
  const tree = container.querySelector("#entityTree");
  const banks = summary.banks || [];

  tree.innerHTML = `
    <!-- Banks Section -->
    <div>
      <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50 mb-2">Institutions (${banks.length})</p>
      <div class="space-y-1.5" id="bankList">
        ${banks.map((bank) => `
          <div class="entity-item rounded-xl px-3 py-2.5 border border-transparent hover:border-line hover:bg-white/[0.02] cursor-pointer transition" data-entity-id="inst-${bank.slug}" data-search="${bank.name.toLowerCase()}">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="inline-block h-3 w-3 rounded-sm bg-[#7c6aef]"></span>
                <span class="text-sm font-medium text-white">${bank.name}</span>
              </div>
              <div class="flex items-center gap-1.5">
                ${bank.alertCount ? `<span class="rounded-full bg-flare/15 px-2 py-0.5 text-[10px] font-semibold text-flare">${bank.alertCount}</span>` : ""}
                <span class="text-xs text-mist/40">${bank.borrowerCount}b</span>
              </div>
            </div>
          </div>
        `).join("")}
      </div>
    </div>

    <!-- Recent News Section -->
    <div>
      <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50 mb-2">Recent News (${summary.recentNews?.length || 0})</p>
      <div class="space-y-1.5">
        ${(summary.recentNews || []).map((news) => `
          <div class="entity-item rounded-xl px-3 py-2 border border-transparent hover:border-flare/20 hover:bg-flare/[0.03] cursor-pointer transition" data-news-id="${news.id}" data-search="${news.title?.toLowerCase() || ''}">
            <div class="flex items-center gap-2">
              <span class="inline-block h-3 w-3 flex-shrink-0 rounded-sm bg-[#f5516b]"></span>
              <span class="text-xs text-mist/70 truncate">${news.title}</span>
            </div>
            <div class="mt-1 text-[10px] text-mist/40 pl-5">${news.source} &middot; ${news.date} &middot; sentiment: ${news.sentiment_score ?? "n/a"}</div>
          </div>
        `).join("")}
      </div>
    </div>

    <!-- Recent Impacts Section -->
    <div>
      <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50 mb-2">Recent Impacts (${summary.recentImpacts?.length || 0})</p>
      <div class="space-y-1.5">
        ${(summary.recentImpacts || []).slice(0, 8).map((impact) => `
          <div class="entity-item rounded-xl px-3 py-2 border border-transparent hover:border-line hover:bg-white/[0.02] cursor-pointer transition" data-search="${impact.title?.toLowerCase() || ''}">
            <div class="flex items-center gap-2">
              <span class="inline-block h-3 w-3 rounded-sm bg-[#4a9af5]" style="transform:rotate(45deg)"></span>
              <span class="text-xs text-mist/70 truncate">${impact.title}</span>
            </div>
            <div class="mt-1 flex gap-1.5 pl-5">
              <span class="rounded-full bg-acid/10 px-2 py-0.5 text-[9px] uppercase text-acid">${impact.category}</span>
              <span class="rounded-full bg-cyan/10 px-2 py-0.5 text-[9px] uppercase text-cyan">${impact.severity}</span>
            </div>
          </div>
        `).join("")}
      </div>
    </div>
  `;

  // Wire entity click events
  tree.querySelectorAll(".entity-item[data-entity-id]").forEach((item) => {
    item.addEventListener("click", () => selectEntity(item.dataset.entityId));
    item.addEventListener("dblclick", () => {
      const id = item.dataset.entityId;
      emit("navigate", { hash: "#/timeline", entity: id });
    });
  });

  // Wire news click events
  tree.querySelectorAll(".entity-item[data-news-id]").forEach((item) => {
    item.addEventListener("click", () => openNewsDrawer(item.dataset.newsId));
  });
}

function filterTree() {
  const query = container.querySelector("#entitySearch").value.toLowerCase().trim();
  container.querySelectorAll(".entity-item").forEach((item) => {
    const searchText = item.dataset.search || "";
    item.style.display = !query || searchText.includes(query) ? "" : "none";
  });
}

const SEVERITY_COLOR = { critical: "#ff4d6d", high: "#ff7a59", medium: "#f1cf6a", low: "#7cf0d7" };
const SENTIMENT_LABEL = (s) => s == null ? "n/a" : s > 0.2 ? "Positive" : s < -0.2 ? "Negative" : "Neutral";
const SENTIMENT_COLOR = (s) => s == null ? "#9aa5b1" : s > 0.2 ? "#22c993" : s < -0.2 ? "#ff4d6d" : "#f1cf6a";

async function openNewsDrawer(eventId) {
  // Show loading state immediately
  openDrawer("News Event", `<div class="skeleton h-40 rounded-xl"></div>`);

  try {
    const data = await requestJson(`/api/v2/news/${encodeURIComponent(eventId)}`);
    const { event, borrowers, impacts, actions = [], risks = [], consequences = [], signals, articleRiskSignals = [], alerts, persons = [], companies = [] } = data;

    const sentimentScore = event.sentiment_score;
    const sentimentLabel = SENTIMENT_LABEL(sentimentScore);
    const sentimentColor = SENTIMENT_COLOR(sentimentScore);

    const html = `
      <div class="space-y-5">
        <!-- Header -->
        <div>
          <div class="flex items-center gap-2 mb-2">
            <span class="inline-block h-2.5 w-2.5 rounded-sm bg-[#f5516b]"></span>
            <span class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50">News Event</span>
          </div>
          <h3 class="font-display text-lg text-white leading-snug">${event.title}</h3>
        </div>

        <!-- Source & Metadata -->
        <div class="grid grid-cols-2 gap-2">
          <div class="rounded-xl bg-night/60 p-3">
            <p class="text-[10px] uppercase text-mist/40 mb-1">Source</p>
            <p class="text-sm text-mist/80 font-medium">${event.source || "Unknown"}</p>
            <p class="text-[10px] text-mist/40 mt-0.5">${event.date || ""}</p>
          </div>
          <div class="rounded-xl bg-night/60 p-3">
            <p class="text-[10px] uppercase text-mist/40 mb-1">Sentiment</p>
            <p class="text-sm font-medium" style="color:${sentimentColor}">${sentimentLabel}</p>
            <p class="text-[10px] text-mist/40 mt-0.5">${sentimentScore != null ? sentimentScore.toFixed(2) : "n/a"}</p>
          </div>
        </div>

        ${event.url ? `
        <a href="${event.url}" target="_blank" rel="noopener noreferrer"
           class="flex items-center gap-2 rounded-xl bg-night/60 px-4 py-3 text-sm text-cyan hover:bg-night/80 transition group">
          <svg class="h-4 w-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
          <span class="truncate">${event.url}</span>
          <span class="ml-auto text-[10px] text-mist/40 group-hover:text-cyan transition">Open →</span>
        </a>
        ` : ""}

        <!-- Named Persons -->
        ${persons.length ? `
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">People Mentioned (${persons.length})</p>
          <div class="space-y-1.5">
            ${persons.map((p) => `
              <div class="rounded-lg bg-night/50 px-3 py-2.5">
                <div class="flex items-center gap-2 mb-0.5">
                  <svg class="h-3 w-3 flex-shrink-0 text-[#e066ff]" fill="currentColor" viewBox="0 0 20 20"><path d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z"/></svg>
                  <span class="text-sm font-medium text-mist/90">${p.name}</span>
                  <span class="ml-auto rounded-full bg-[#e066ff]/10 px-2 py-0.5 text-[9px] text-[#e066ff] uppercase">${p.role}</span>
                </div>
                ${p.context ? `<p class="text-[10px] text-mist/50 pl-5">${p.context}</p>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
        ` : ""}

        <!-- Companies Mentioned -->
        ${companies.length ? `
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Companies Mentioned (${companies.length})</p>
          <div class="space-y-1.5">
            ${companies.map((c) => `
              <div class="rounded-lg bg-night/50 px-3 py-2.5">
                <div class="flex items-center gap-2 mb-0.5">
                  <svg class="h-3 w-3 flex-shrink-0 text-[#66ccff]" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M4 4a2 2 0 012-2h8a2 2 0 012 2v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4zm3 1h6v2H7V5zm6 4H7v2h6V9zm-6 4h6v2H7v-2z" clip-rule="evenodd"/></svg>
                  <span class="text-sm font-medium text-mist/90">${c.name}</span>
                  <span class="ml-auto rounded-full bg-[#66ccff]/10 px-2 py-0.5 text-[9px] text-[#66ccff] uppercase">${c.role}</span>
                </div>
                ${c.context ? `<p class="text-[10px] text-mist/50 pl-5">${c.context}</p>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
        ` : ""}

        <!-- Borrowers (Known Portfolio Entities) -->
        ${borrowers.length ? `
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Portfolio Borrowers (${borrowers.length})</p>
          <div class="space-y-1.5">
            ${borrowers.map((b) => `
              <div class="flex items-center justify-between rounded-lg bg-night/50 px-3 py-2">
                <div class="flex items-center gap-2">
                  <span class="inline-block h-2.5 w-2.5 rounded-full bg-[#22c993]"></span>
                  <span class="text-sm text-mist/80">${b.name}</span>
                </div>
                ${b.institution_name ? `<span class="text-[10px] text-mist/40">${b.institution_name}</span>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
        ` : ""}

        <!-- Risk Signals -->
        ${signals.length ? `
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Risk Signals (${signals.length})</p>
          <div class="space-y-2">
            ${signals.map((s) => `
              <div class="rounded-xl bg-night/50 px-3 py-2.5 border-l-2 border-[#f1cf6a]">
                <div class="flex items-center justify-between mb-1">
                  <span class="text-xs font-medium text-acid">${s.action || "Signal"}</span>
                  ${s.borrower_name ? `<span class="text-[10px] text-mist/40">${s.borrower_name}</span>` : ""}
                </div>
                ${s.consequence ? `<p class="text-xs text-mist/60">${s.consequence}</p>` : ""}
                ${s.impact_summary ? `<p class="text-[10px] text-mist/40 mt-1">${s.impact_summary}</p>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
        ` : ""}

        ${articleRiskSignals.length ? `
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Entity Risk Signals (${articleRiskSignals.length})</p>
          <div class="space-y-2">
            ${articleRiskSignals.map((s) => `
              <div class="rounded-xl bg-night/50 px-3 py-2.5 border-l-2 border-[#ffd166]">
                <div class="flex items-center gap-2 mb-1">
                  <span class="rounded-full bg-[#ffd166]/15 px-2 py-0.5 text-[9px] uppercase text-[#ffd166]">${s.entity_type || "entity"}</span>
                  ${s.severity ? `<span class="rounded-full bg-cyan/10 px-2 py-0.5 text-[9px] uppercase text-cyan">${s.severity}</span>` : ""}
                </div>
                <p class="text-xs text-mist/85 font-medium">${s.entity_name || "Unnamed entity"}</p>
                ${s.date ? `<p class="text-[10px] text-mist/40 mt-1">${s.date}</p>` : ""}
                ${s.category ? `<p class="text-[10px] text-mist/45 mt-1">${s.category}</p>` : ""}
                ${s.rationale ? `<p class="text-[10px] text-mist/55 mt-1 leading-relaxed">${s.rationale}</p>` : ""}
                ${s.trigger_text ? `<blockquote class="mt-2 border-l-2 border-mist/20 pl-2 text-[10px] text-mist/40 italic">"${s.trigger_text}"</blockquote>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
        ` : ""}

        ${actions.length ? `
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Actions (${actions.length})</p>
          <div class="space-y-2">
            ${actions.map((a) => `
              <div class="rounded-xl bg-night/50 px-3 py-2.5 border-l-2 border-[#f5a623]">
                <p class="text-xs text-mist/85 font-medium">${a.entity_name || "Entity"}</p>
                ${a.date ? `<p class="text-[10px] text-mist/40 mt-1">${a.date}</p>` : ""}
                ${a.summary ? `<p class="text-[10px] text-mist/55 mt-1 leading-relaxed">${a.summary}</p>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
        ` : ""}

        ${risks.length ? `
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Risks (${risks.length})</p>
          <div class="space-y-2">
            ${risks.map((r) => `
              <div class="rounded-xl bg-night/50 px-3 py-2.5 border-l-2 border-[#ffd166]">
                <p class="text-xs text-mist/85 font-medium">${r.entity_name || "Entity"}${r.category ? ` · ${r.category}` : ""}</p>
                ${r.rationale ? `<p class="text-[10px] text-mist/55 mt-1 leading-relaxed">${r.rationale}</p>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
        ` : ""}

        <!-- Possible Impacts -->
        ${impacts.length ? `
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Possible Impacts (${impacts.length})</p>
          <div class="space-y-2">
            ${impacts.map((imp) => `
              <div class="rounded-xl bg-night/50 px-3 py-2.5 border-l-2" style="border-color:${SEVERITY_COLOR[imp.severity] || "#4a9af5"}">
                <div class="flex items-center gap-2 mb-1">
                  <span class="rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase" style="background:${SEVERITY_COLOR[imp.severity] || "#4a9af5"}22;color:${SEVERITY_COLOR[imp.severity] || "#4a9af5"}">${imp.severity || "unknown"}</span>
                  <span class="rounded-full bg-cyan/10 px-2 py-0.5 text-[9px] uppercase text-cyan">${imp.category || ""}</span>
                </div>
                ${imp.impact_date ? `<p class="text-[10px] text-mist/40 mb-1">${imp.impact_date}</p>` : ""}
                ${imp.trigger_entity ? `<p class="text-[10px] text-mist/50 mb-1">Re: <span class="text-white/70">${imp.trigger_entity}</span></p>` : ""}
                <p class="text-xs text-mist/80 font-medium">${imp.title}</p>
                ${imp.rationale ? `<p class="text-[10px] text-mist/50 mt-1 leading-relaxed">${imp.rationale}</p>` : ""}
                ${imp.trigger_text ? `<blockquote class="mt-2 border-l-2 border-mist/20 pl-2 text-[10px] text-mist/40 italic">"${imp.trigger_text}"</blockquote>` : ""}
                ${renderImpactLinks("Linked borrowers", imp.linked_borrowers, "text-[#22c993]")}
                ${renderImpactLinks("Linked people", imp.linked_persons, "text-[#e066ff]")}
                ${renderImpactLinks("Linked companies", imp.linked_companies, "text-[#66ccff]")}
                ${imp.basel_lens ? `<p class="text-[10px] text-mist/40 mt-1">Basel lens: ${imp.basel_lens}</p>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
        ` : ""}

        ${consequences.length ? `
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Consequences (${consequences.length})</p>
          <div class="space-y-2">
            ${consequences.map((c) => `
              <div class="rounded-xl bg-night/50 px-3 py-2.5 border-l-2 border-[#ff8f66]">
                <p class="text-xs text-mist/85 font-medium">${c.category || "Consequence"}</p>
                ${c.date ? `<p class="text-[10px] text-mist/40 mt-1">${c.date}</p>` : ""}
                ${c.summary ? `<p class="text-[10px] text-mist/55 mt-1 leading-relaxed">${c.summary}</p>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
        ` : ""}

        <!-- Supervisory Alerts -->
        ${alerts.length ? `
        <div>
          <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Supervisory Alerts (${alerts.length})</p>
          <div class="space-y-2">
            ${alerts.map((a) => `
              <div class="rounded-xl bg-night/50 px-3 py-2.5 border-l-2 border-[#ff4d6d]">
                <div class="flex items-center justify-between mb-1">
                  <span class="text-xs font-medium text-flare">${a.bank}</span>
                  <span class="font-mono text-[10px] text-mist/40">Risk: ${a.risk_score ?? "n/a"}</span>
                </div>
                <p class="text-xs text-mist/70">${a.borrower}</p>
                ${a.consequence ? `<p class="text-[10px] text-mist/50 mt-1">${a.consequence}</p>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
        ` : ""}

        ${!persons.length && !companies.length && !borrowers.length && !signals.length && !impacts.length && !alerts.length ? `
        <p class="text-sm text-mist/40">No entities or risk data linked to this news event yet. Re-ingest the article to extract named entities.</p>
        ` : ""}
      </div>
    `;

    openDrawer(event.title, html);
  } catch (err) {
    openDrawer("News Event", `<p class="text-sm text-flare">${err.message}</p>`);
  }
}

async function selectEntity(entityId) {
  // Highlight selected
  container.querySelectorAll(".entity-item").forEach((el) => el.classList.remove("border-cyan/30", "bg-cyan/5"));
  const selected = container.querySelector(`[data-entity-id="${entityId}"]`);
  if (selected) selected.classList.add("border-cyan/30", "bg-cyan/5");

  const detail = container.querySelector("#entityDetail");
  detail.innerHTML = `<div class="skeleton h-20"></div>`;

  try {
    const related = await requestJson(`/api/v2/related/${encodeURIComponent(entityId)}`);
    renderEntityDetail(related);
    renderMiniGraph(related, entityId);
  } catch (err) {
    detail.innerHTML = `<p class="text-sm text-flare">${err.message}</p>`;
  }
}

function renderEntityDetail(data) {
  const detail = container.querySelector("#entityDetail");
  const entity = data.entity;

  let html = `
    <div class="flex items-center justify-between mb-4">
      <div>
        <span class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50">${entity.type}</span>
        <h3 class="font-display text-xl text-white">${entity.name || entity.id}</h3>
      </div>
      <div class="flex gap-2">
        <button class="cortex-action px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-cyan" id="viewCausation">Causation</button>
        <button class="cortex-action px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-acid" id="viewFullDetail">Full Detail</button>
      </div>
    </div>
  `;

  if (entity.type === "institution") {
    html += `
      <div class="grid gap-3 sm:grid-cols-3 mb-4">
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Borrowers</p>
          <p class="font-display text-2xl text-white mt-1">${data.borrowers?.length || 0}</p>
        </div>
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Sectors</p>
          <p class="font-display text-2xl text-cyan mt-1">${data.sectors?.length || 0}</p>
        </div>
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Alerts</p>
          <p class="font-display text-2xl text-flare mt-1">${data.alerts?.length || 0}</p>
        </div>
      </div>
      ${data.borrowers?.length ? `
        <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Top Borrowers</p>
        <div class="grid gap-1.5 max-h-48 overflow-y-auto scrollbar-thin">
          ${data.borrowers.slice(0, 10).map((b) => `
            <div class="flex items-center justify-between rounded-lg px-3 py-2 bg-night/40 text-sm">
              <span class="text-mist/80">${b.name}</span>
              <div class="flex items-center gap-2">
                <span class="text-xs text-mist/40">${formatExposure(b.exposure)}</span>
                ${b.signal_count > 0 ? `<span class="rounded-full bg-acid/15 px-1.5 py-0.5 text-[9px] text-acid">${b.signal_count}s</span>` : ""}
              </div>
            </div>
          `).join("")}
        </div>
      ` : ""}
    `;
  } else if (entity.type === "borrower") {
    html += `
      <div class="grid gap-3 sm:grid-cols-3 mb-4">
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Banks exposed</p>
          <p class="font-display text-2xl text-white mt-1">${data.banks?.length || 0}</p>
        </div>
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">News mentions</p>
          <p class="font-display text-2xl text-cyan mt-1">${data.news?.length || 0}</p>
        </div>
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Signals</p>
          <p class="font-display text-2xl text-acid mt-1">${data.signals?.length || 0}</p>
        </div>
      </div>
      ${data.sector ? `<p class="text-xs text-mist/50 mb-3">Sector: <span class="text-mist/80">${data.sector.name}</span></p>` : ""}
      ${data.banks?.length ? `
        <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50 mb-2">Exposed Banks</p>
        <div class="grid gap-1.5">
          ${data.banks.map((b) => `
            <div class="flex items-center justify-between rounded-lg px-3 py-2 bg-night/40 text-sm">
              <span class="text-mist/80">${b.name}</span>
              <span class="text-xs text-mist/40">${formatExposure(b.exposure)}</span>
            </div>
          `).join("")}
        </div>
      ` : ""}
    `;
  } else if (entity.type === "sector") {
    html += `
      <div class="grid gap-3 sm:grid-cols-2 mb-4">
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Banks exposed</p>
          <p class="font-display text-2xl text-white mt-1">${data.banks?.length || 0}</p>
        </div>
        <div class="rounded-xl bg-night/60 p-3">
          <p class="text-[10px] uppercase text-mist/40">Borrowers</p>
          <p class="font-display text-2xl text-cyan mt-1">${data.borrowers?.length || 0}</p>
        </div>
      </div>
    `;
  }

  detail.innerHTML = html;

  detail.querySelector("#viewCausation")?.addEventListener("click", () => {
    emit("navigate", { hash: "#/timeline", entity: entity.id });
  });
  detail.querySelector("#viewFullDetail")?.addEventListener("click", () => {
    openDrawer(entity.name || entity.id, `<pre class="text-xs leading-5 text-mist/70 overflow-x-auto">${JSON.stringify(data, null, 2)}</pre>`);
  });
}

function renderMiniGraph(data, entityId) {
  const graphContainer = container.querySelector("#miniGraph");
  const nodes = [{ data: { id: entityId, label: data.entity.name || entityId, type: data.entity.type }, classes: data.entity.type }];
  const edges = [];

  const addNodes = (items, type, relType) => {
    for (const item of (items || [])) {
      if (!item.id) continue;
      nodes.push({ data: { id: item.id, label: item.name || item.id, type }, classes: type });
      edges.push({ data: { id: `${entityId}-${item.id}`, source: entityId, target: item.id, type: relType }, classes: relType });
    }
  };

  if (data.entity.type === "institution") {
    addNodes(data.borrowers, "borrower", "bank-borrower");
    addNodes(data.sectors, "sector", "bank-sector");
    addNodes(data.personnel, "personnel", "bank-personnel");
    addNodes(data.partners, "partner", "bank-partner");
    addNodes(data.subsidiaries, "subsidiary", "bank-subsidiary");
  } else if (data.entity.type === "borrower") {
    addNodes(data.banks, "institution", "bank-borrower");
    addNodes(data.news, "news", "borrower-news");
    if (data.sector) {
      nodes.push({ data: { id: data.sector.id, label: data.sector.name, type: "sector" }, classes: "sector" });
      edges.push({ data: { id: `${entityId}-${data.sector.id}`, source: entityId, target: data.sector.id, type: "borrower-sector" }, classes: "borrower-sector" });
    }
  } else if (data.entity.type === "sector") {
    addNodes(data.banks, "institution", "bank-sector");
    addNodes(data.borrowers, "borrower", "borrower-sector");
  }

  if (miniCy) miniCy.destroy();
  miniCy = window.cytoscape({
    container: graphContainer,
    elements: [...nodes, ...edges],
    layout: { name: "cose", animate: false, padding: 24 },
    style: [
      { selector: "node", style: { label: "data(label)", color: "#edf0f7", "font-size": 10, "font-family": "IBM Plex Sans", "text-wrap": "wrap", "text-max-width": 80, "text-valign": "bottom", "text-margin-y": 8, width: 26, height: 26, "background-color": "#7c6aef", "border-width": 2, "border-color": "rgba(124,106,239,0.4)" } },
      { selector: "node.borrower", style: { "background-color": "#22c993" } },
      { selector: "node.sector", style: { "background-color": "#f5a623" } },
      { selector: "node.news", style: { "background-color": "#f5516b", shape: "round-rectangle" } },
      { selector: "node.personnel", style: { "background-color": "#e066ff" } },
      { selector: "node.partner", style: { "background-color": "#66ccff" } },
      { selector: "node.subsidiary", style: { "background-color": "#ff9966" } },
      { selector: "edge", style: { width: 1.5, "line-color": "rgba(124,106,239,0.35)", "curve-style": "bezier", opacity: 0.8 } },
      { selector: "edge.bank-borrower", style: { "line-color": "rgba(124,106,239,0.5)" } },
      { selector: "edge.bank-sector", style: { "line-color": "rgba(34,201,147,0.45)" } },
      { selector: "edge.borrower-news", style: { "line-color": "rgba(245,81,107,0.45)" } },
      { selector: "edge.borrower-sector", style: { "line-color": "rgba(245,166,35,0.45)", "line-style": "dashed" } },
    ],
  });
}
