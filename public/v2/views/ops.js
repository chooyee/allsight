import { requestJson, cardClass, showError, invalidateCache } from "../app.js";

let container = null;
let pollInterval = null;
let chatHistory = [];
let crawlMode = "risk";

const TABS = [
  { id: "risk", label: "Risk Crawl" },
  { id: "osint", label: "OSINT" },
  { id: "ingest", label: "Article Ingest" },
  { id: "chat", label: "Analyst Chat" },
  { id: "aliases", label: "Entity Aliases" },
  { id: "database", label: "Database" },
];

let activeTab = "risk";

export function mount(el) {
  container = el;
  render();
  wireEvents();
  pollInterval = setInterval(() => refreshCrawlStatus().catch(() => {}), 5000);
}

export function unmount() {
  if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
  container = null;
}

function render() {
  container.innerHTML = `
    <div class="space-y-5">
      <div>
        <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Operations</p>
        <h2 class="mt-2 font-display text-2xl font-semibold text-white">Crawl, Ingest &amp; Chat</h2>
      </div>

      <!-- Tab Bar -->
      <div class="tab-bar">
        ${TABS.map((t) => `<div class="tab-item ${t.id === activeTab ? "active" : ""}" data-tab="${t.id}">${t.label}</div>`).join("")}
      </div>

      <!-- Tab Content -->
      <div id="tabContent"></div>
    </div>
  `;

  renderTab();
}

function renderTab() {
  const content = container.querySelector("#tabContent");
  switch (activeTab) {
    case "risk": return renderRiskCrawl(content);
    case "osint": return renderOsint(content);
    case "ingest": return renderIngest(content);
    case "chat": return renderChat(content);
    case "aliases": return renderAliases(content);
    case "database": return renderDatabase(content);
  }
}

function renderRiskCrawl(el) {
  el.innerHTML = `
    <div class="grid gap-5 xl:grid-cols-2 mt-4">
      <div class="space-y-4">
        <form id="riskCrawlForm" class="space-y-4">
          <label class="grid gap-2 text-sm text-mist/70">
            <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Start URLs</span>
            <textarea name="startUrls" rows="3" placeholder="https://theedgemarkets.com" class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none placeholder:text-mist/40"></textarea>
          </label>
          <div class="grid gap-4 md:grid-cols-2">
            <label class="grid gap-2 text-sm text-mist/70">
              <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Max steps</span>
              <input type="number" name="maxSteps" min="1" max="50" value="12" class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none" />
            </label>
            <label class="grid gap-2 text-sm text-mist/70">
              <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Delay ms</span>
              <input type="number" name="delayMs" min="0" step="100" value="800" class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none" />
            </label>
          </div>
          <div class="grid gap-2 text-sm text-mist/70">
            <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Region focus</span>
            <div class="flex flex-wrap gap-4">
              ${["Malaysia", "Singapore", "Indonesia"].map((r) => `
                <label class="flex items-center gap-2 cursor-pointer text-white">
                  <input type="checkbox" name="region_focus" value="${r}" checked class="accent-cyan" />${r}
                </label>
              `).join("")}
            </div>
          </div>
          <div class="flex items-center gap-3">
            <button type="submit" class="cortex-action px-6 py-3 font-mono text-[11px] uppercase tracking-[0.22em] text-cyan">Start crawl</button>
            <button type="button" id="refreshCrawl" class="cortex-action px-4 py-2 font-mono text-[11px] uppercase tracking-[0.2em] text-mist">Refresh</button>
            <span id="crawlState" class="font-mono text-[11px] uppercase tracking-[0.2em] text-acid">idle</span>
          </div>
        </form>
        <p id="riskStatus" class="font-mono text-xs text-mist/50 min-h-[1.25rem]"></p>
      </div>
      <div class="space-y-3">
        <div class="cortex-card rounded-[1.5rem] p-4">
          <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70 mb-3">Recent crawl log</p>
          <div id="riskLog" class="grid gap-2 max-h-64 overflow-y-auto scrollbar-thin text-sm text-mist/60">No steps yet.</div>
        </div>
        <div class="cortex-card rounded-[1.5rem] p-4">
          <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70 mb-3">Generated alerts</p>
          <div id="riskAlerts" class="grid gap-2 max-h-64 overflow-y-auto scrollbar-thin text-sm text-mist/60">No alerts yet.</div>
        </div>
      </div>
    </div>
  `;
}

function renderOsint(el) {
  el.innerHTML = `
    <div class="grid gap-5 xl:grid-cols-2 mt-4">
      <form id="osintForm" class="space-y-4">
        <label class="grid gap-2 text-sm text-mist/70">
          <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Target bank</span>
          <input type="text" name="targetBank" placeholder="e.g. Maybank" class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none placeholder:text-mist/40" />
        </label>
        <label class="grid gap-2 text-sm text-mist/70">
          <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Start URLs</span>
          <textarea name="startUrls" rows="3" placeholder="https://theedgemarkets.com" class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none placeholder:text-mist/40"></textarea>
        </label>
        <div class="grid gap-4 md:grid-cols-2">
          <label class="grid gap-2 text-sm text-mist/70">
            <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Max steps</span>
            <input type="number" name="maxSteps" min="1" max="50" value="12" class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none" />
          </label>
          <label class="grid gap-2 text-sm text-mist/70">
            <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Delay ms</span>
            <input type="number" name="delayMs" min="0" step="100" value="800" class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none" />
          </label>
        </div>
        <div class="flex items-center gap-3">
          <button type="submit" class="cortex-action px-6 py-3 font-mono text-[11px] uppercase tracking-[0.22em] text-cyan">Start OSINT</button>
          <span id="osintState" class="font-mono text-[11px] uppercase tracking-[0.2em] text-acid">idle</span>
        </div>
        <p id="osintStatus" class="font-mono text-xs text-mist/50 min-h-[1.25rem]"></p>
      </form>
      <div class="cortex-card rounded-[1.5rem] p-4">
        <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70 mb-3">OSINT Intelligence</p>
        <div id="osintOutput" class="grid gap-2 max-h-96 overflow-y-auto scrollbar-thin text-sm text-mist/60">No intel yet.</div>
      </div>
    </div>
  `;
}

function renderIngest(el) {
  el.innerHTML = `
    <div class="grid gap-5 xl:grid-cols-2 mt-4">
      <form id="ingestForm" class="space-y-4">
        <div class="grid gap-4 md:grid-cols-2">
          <label class="grid gap-2 text-sm text-mist/70">
            <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Title</span>
            <input type="text" name="title" required class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none" />
          </label>
          <label class="grid gap-2 text-sm text-mist/70">
            <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Source</span>
            <input type="text" name="source" value="Manual Review" required class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none" />
          </label>
          <label class="grid gap-2 text-sm text-mist/70">
            <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Date</span>
            <input type="date" name="date" value="${new Date().toISOString().slice(0, 10)}" required class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none" />
          </label>
          <label class="grid gap-2 text-sm text-mist/70">
            <span class="font-mono text-[11px] uppercase tracking-[0.24em]">URL</span>
            <input type="url" name="url" required class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none" />
          </label>
        </div>
        <label class="grid gap-2 text-sm text-mist/70">
          <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Sentiment score (-1 to 1)</span>
          <input type="number" name="sentiment_score" min="-1" max="1" step="0.1" placeholder="-0.5" class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none placeholder:text-mist/40" />
        </label>
        <label class="grid gap-2 text-sm text-mist/70">
          <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Article body</span>
          <textarea name="body" rows="8" required class="scrollbar-thin cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none placeholder:text-mist/40"></textarea>
        </label>
        <div class="flex items-center gap-3">
          <button type="submit" class="cortex-action px-6 py-3 font-mono text-[11px] uppercase tracking-[0.22em] text-flare">Ingest article</button>
        </div>
        <p id="ingestStatus" class="font-mono text-xs text-mist/50 min-h-[1.25rem]"></p>
      </form>
      <div class="cortex-card rounded-[1.5rem] p-4">
        <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70 mb-3">Investigation Result</p>
        <div id="ingestResult" class="grid gap-2 text-sm text-mist/60">Submit an article to see results.</div>
      </div>
    </div>
  `;
}

function renderChat(el) {
  el.innerHTML = `
    <div class="grid gap-5 xl:grid-cols-[1.1fr_0.9fr] mt-4">
      <div class="flex flex-col rounded-[1.75rem] border border-cyan/20 bg-dusk/50 p-4" style="height:32rem">
        <div id="chatTranscript" class="scrollbar-thin min-h-0 flex-1 space-y-3 overflow-y-auto rounded-2xl bg-night/50 p-4 text-sm text-mist">
          <div class="flex flex-col items-center justify-center h-full text-center gap-2">
            <svg class="h-8 w-8 text-mist/30" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"/></svg>
            <p class="text-xs text-mist/40">Ask about borrowers, sectors, exposures, or news articles.</p>
          </div>
        </div>
        <form id="chatForm" class="mt-3 grid gap-2">
          <textarea id="chatInput" name="message" rows="2" placeholder="Ask about a borrower, sector, or article..." class="scrollbar-thin cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none placeholder:text-mist/40"></textarea>
          <div class="flex items-center gap-3">
            <button type="submit" class="inline-flex items-center gap-2 rounded-xl bg-cyan px-5 py-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-night hover:bg-white transition">
              <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7l5 5m0 0l-5 5m5-5H6"/></svg>
              Send
            </button>
            <p id="chatStatus" class="font-mono text-xs text-mist/50"></p>
          </div>
        </form>
      </div>
      <div class="grid gap-3">
        <div class="cortex-card rounded-[1.5rem] p-4">
          <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70 mb-3">Kuzu Evidence</p>
          <div id="chatKuzuEvidence" class="scrollbar-thin max-h-56 overflow-y-auto text-sm text-mist/60">No graph queries yet.</div>
        </div>
        <div class="cortex-card rounded-[1.5rem] p-4">
          <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70 mb-3">LanceDB Evidence</p>
          <div id="chatLanceEvidence" class="scrollbar-thin max-h-56 overflow-y-auto text-sm text-mist/60">No searches yet.</div>
        </div>
      </div>
    </div>
  `;
}

function renderAliases(el) {
  el.innerHTML = `
    <div class="grid gap-5 xl:grid-cols-[420px_1fr] mt-4">
      <form id="aliasForm" class="space-y-4">
        <div class="cortex-card rounded-[1.5rem] p-5 space-y-4">
          <div>
            <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Teach Entity Equivalence</p>
            <h3 class="mt-2 text-lg font-semibold text-white">Mark Two Names As The Same Entity</h3>
            <p class="mt-2 text-sm text-mist/60">Use the canonical name you want stored in the graph, then add a short form, abbreviation, or alternate spelling as its alias.</p>
          </div>

          <label class="grid gap-2 text-sm text-mist/70">
            <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Canonical entity</span>
            <input list="entityNames" name="canonical" placeholder="Bank Negara Malaysia" class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none placeholder:text-mist/40" />
          </label>

          <label class="grid gap-2 text-sm text-mist/70">
            <span class="font-mono text-[11px] uppercase tracking-[0.24em]">Alias</span>
            <input name="alias" placeholder="BNM" class="cortex-input w-full rounded-2xl px-4 py-3 text-sm text-white outline-none placeholder:text-mist/40" />
          </label>

          <datalist id="entityNames"></datalist>

          <div class="flex items-center gap-3">
            <button type="submit" class="cortex-action px-6 py-3 font-mono text-[11px] uppercase tracking-[0.22em] text-cyan">Save Alias</button>
            <button type="button" id="refreshAliasesBtn" class="cortex-action px-4 py-2 font-mono text-[11px] uppercase tracking-[0.2em] text-mist">Refresh</button>
          </div>

          <p id="aliasStatus" class="font-mono text-xs text-mist/50 min-h-[1.25rem]"></p>
        </div>
      </form>

      <div class="cortex-card rounded-[1.5rem] p-5">
        <div class="flex items-start justify-between gap-4 mb-4">
          <div>
            <p class="font-mono text-[11px] uppercase tracking-[0.28em] text-mist/70">Known Alias Groups</p>
            <h3 class="mt-2 text-lg font-semibold text-white">Current Canonical Mappings</h3>
          </div>
          <span id="aliasGroupCount" class="rounded-full bg-white/[0.04] px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-mist/50">0 groups</span>
        </div>
        <div id="aliasGroups" class="grid gap-3 max-h-[36rem] overflow-y-auto scrollbar-thin text-sm text-mist/60">Loading aliases...</div>
      </div>
    </div>
  `;

  loadAliasManager();
}

function wireEvents() {
  // Tab switching
  container.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-tab]");
    if (tab) {
      activeTab = tab.dataset.tab;
      container.querySelectorAll(".tab-item").forEach((t) => t.classList.toggle("active", t.dataset.tab === activeTab));
      renderTab();
      wireTabForms();
    }
  });
  wireTabForms();
}

function wireTabForms() {
  // Risk crawl
  const riskForm = container.querySelector("#riskCrawlForm");
  if (riskForm) {
    riskForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(riskForm);
      const status = container.querySelector("#riskStatus");
      status.textContent = "Starting risk crawl...";
      try {
        const res = await requestJson("/api/crawl/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            startUrls: String(fd.get("startUrls") || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
            maxSteps: Number(fd.get("maxSteps") || 12),
            delayMs: Number(fd.get("delayMs") || 800),
            region_focus: fd.getAll("region_focus"),
          }),
        });
        status.textContent = "Crawl started.";
        updateCrawlUI(res);
      } catch (err) {
        status.textContent = err.message;
        status.classList.add("text-flare");
      }
    });
    container.querySelector("#refreshCrawl")?.addEventListener("click", refreshCrawlStatus);
  }

  // OSINT
  const osintForm = container.querySelector("#osintForm");
  if (osintForm) {
    osintForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(osintForm);
      const status = container.querySelector("#osintStatus");
      status.textContent = "Starting OSINT crawl...";
      try {
        const res = await requestJson("/api/osint/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetBank: fd.get("targetBank"),
            startUrls: String(fd.get("startUrls") || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
            maxSteps: Number(fd.get("maxSteps") || 12),
            delayMs: Number(fd.get("delayMs") || 800),
          }),
        });
        status.textContent = "OSINT crawl started.";
      } catch (err) {
        status.textContent = err.message;
      }
    });
  }

  // Ingest
  const ingestForm = container.querySelector("#ingestForm");
  if (ingestForm) {
    ingestForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(ingestForm);
      const status = container.querySelector("#ingestStatus");
      const result = container.querySelector("#ingestResult");
      status.textContent = "Ingesting article...";
      try {
        const res = await requestJson("/api/news/ingest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(Object.fromEntries(fd.entries())),
        });
        status.textContent = `Done. ${res.alerts?.length || 0} alerts generated.`;
        invalidateCache("/api/");
        const brief = res.investigation?.brief || {};
        result.innerHTML = `
          <div class="${cardClass} space-y-2">
            <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50">Summary</p>
            <p class="text-sm text-mist/80">${brief.summary || "No summary."}</p>
          </div>
          ${(brief.riskSignals || []).length ? `<div class="${cardClass} space-y-2">
            <p class="font-mono text-[10px] uppercase tracking-[0.2em] text-mist/50">Risk signals</p>
            <ul class="list-disc pl-5 text-sm text-mist/70 space-y-1">${brief.riskSignals.map((s) => `<li>${s}</li>`).join("")}</ul>
          </div>` : ""}
        `;
      } catch (err) {
        status.textContent = err.message;
      }
    });
  }

  // Chat
  const chatForm = container.querySelector("#chatForm");
  if (chatForm) {
    chatForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = container.querySelector("#chatInput");
      const msg = input.value.trim();
      if (!msg) return;
      chatHistory.push({ role: "user", content: msg });
      input.value = "";
      renderChatMessages();
      const status = container.querySelector("#chatStatus");
      status.textContent = "Querying...";
      try {
        const res = await requestJson("/api/chat/graph", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: msg, history: chatHistory.slice(-6) }),
        });
        chatHistory.push({ role: "assistant", content: res.answer });
        renderChatMessages();
        renderChatEvidence(res.evidence || []);
        status.textContent = `Answered with ${res.model}.`;
      } catch (err) {
        chatHistory.push({ role: "assistant", content: `Error: ${err.message}` });
        renderChatMessages();
        status.textContent = err.message;
      }
    });
  }

  const aliasForm = container.querySelector("#aliasForm");
  if (aliasForm) {
    aliasForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(aliasForm);
      const status = container.querySelector("#aliasStatus");
      status.textContent = "Saving alias...";

      try {
        const canonical = String(fd.get("canonical") || "").trim();
        const alias = String(fd.get("alias") || "").trim();
        const result = await requestJson("/api/entity-aliases", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ canonical, alias }),
        });
        status.textContent = `Saved: ${alias} → ${result.group.canonical}`;
        aliasForm.reset();
        invalidateCache("/api/entity-aliases");
        loadAliasManager();
      } catch (err) {
        status.textContent = err.message;
        status.classList.add("text-flare");
      }
    });

    container.querySelector("#refreshAliasesBtn")?.addEventListener("click", () => {
      invalidateCache("/api/entity-aliases");
      loadAliasManager();
    });
  }
}

async function loadAliasManager() {
  const groupsEl = container?.querySelector("#aliasGroups");
  const datalist = container?.querySelector("#entityNames");
  const countEl = container?.querySelector("#aliasGroupCount");
  if (!groupsEl) return;

  groupsEl.innerHTML = "Loading aliases...";

  try {
    const [groups, entities] = await Promise.all([
      requestJson("/api/entity-aliases"),
      requestJson("/api/entities"),
    ]);

    if (datalist) {
      datalist.innerHTML = entities.map((entity) => `<option value="${entity.name}"></option>`).join("");
    }

    if (countEl) {
      countEl.textContent = `${groups.length} group${groups.length === 1 ? "" : "s"}`;
    }

    if (!groups.length) {
      groupsEl.innerHTML = `<p class="text-sm text-mist/50">No alias groups defined yet.</p>`;
      return;
    }

    groupsEl.innerHTML = groups.map((group) => `
      <div class="${cardClass} space-y-2">
        <div class="flex items-center justify-between gap-3">
          <p class="text-sm text-white">${group.canonical}</p>
          <span class="text-[10px] uppercase tracking-[0.16em] text-mist/40">${group.aliases.length} aliases</span>
        </div>
        <div class="flex flex-wrap gap-2">
          ${group.aliases.map((alias) => `<span class="rounded-full bg-white/[0.04] px-2 py-1 text-[10px] text-mist/70">${alias}</span>`).join("") || `<span class="text-xs text-mist/45">No aliases yet.</span>`}
        </div>
      </div>
    `).join("");
  } catch (err) {
    groupsEl.innerHTML = `<p class="text-sm text-flare">${err.message}</p>`;
  }
}

function renderChatMessages() {
  const transcript = container.querySelector("#chatTranscript");
  if (!transcript) return;
  if (!chatHistory.length) return;
  transcript.innerHTML = chatHistory.map((m) => {
    const isUser = m.role === "user";
    return `
      <div>
        <p class="mb-1 text-[10px] font-semibold uppercase tracking-[0.2em] ${isUser ? "text-right text-mist" : "text-mist/50"}">${isUser ? "You" : "AllSight"}</p>
        <div class="${isUser ? "ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-flare px-3 py-2.5 text-sm text-white" : "mr-auto max-w-[90%] rounded-2xl rounded-bl-sm border border-line bg-night px-3 py-2.5 text-sm text-white"}" style="overflow-wrap:break-word">${m.content.replace(/\n/g, "<br>")}</div>
      </div>`;
  }).join("");
  transcript.scrollTop = transcript.scrollHeight;
}

function renderChatEvidence(evidence) {
  const kuzu = container.querySelector("#chatKuzuEvidence");
  const lance = container.querySelector("#chatLanceEvidence");
  if (!kuzu || !lance) return;

  const kuzuItems = evidence.filter((e) => e.tool === "query_kuzu");
  const lanceItems = evidence.filter((e) => e.tool === "search_lancedb_news");

  kuzu.innerHTML = kuzuItems.length ? kuzuItems.map((item) => `
    <div class="${cardClass} mb-2">
      <pre class="text-[11px] text-mist/50 overflow-x-auto">${item.input?.query || ""}</pre>
      <pre class="mt-2 text-[11px] text-mist/60 max-h-32 overflow-y-auto scrollbar-thin">${JSON.stringify(item.output?.slice?.(0, 5) || item.output, null, 2)}</pre>
    </div>
  `).join("") : "No graph queries yet.";

  lance.innerHTML = lanceItems.length ? lanceItems.map((item) => `
    <div class="${cardClass} mb-2">
      <p class="text-sm text-white">${item.input?.queryText || ""}</p>
      ${(item.output || []).slice(0, 3).map((r) => `<div class="mt-2 text-xs text-mist/60"><strong class="text-mist/80">${r.title}</strong> — ${r.source} ${r.date}</div>`).join("")}
    </div>
  `).join("") : "No searches yet.";
}

function renderDatabase(el) {
  el.innerHTML = `
    <div class="space-y-5 mt-4">
      <div class="cortex-card rounded-[1.75rem] p-5">
        <div class="flex items-start justify-between">
          <div>
            <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Danger Zone</p>
            <h3 class="text-lg font-semibold text-white mt-1">Reset News Database</h3>
            <p class="text-sm text-mist/60 mt-2 max-w-md">
              Deletes all news events, impact assessments, borrower signals, supervisory alerts,
              memory pointers, and extracted article entities from the graph.
              Borrowers and institutions are preserved.
            </p>
            <p class="text-xs text-flare/70 mt-2">This action cannot be undone. Re-ingest articles to rebuild.</p>
          </div>
          <button id="resetNewsBtn" class="cortex-action px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.2em] text-flare border border-flare/30 hover:bg-flare/10 transition flex-shrink-0 ml-6">
            Reset News
          </button>
        </div>
        <div id="resetStatus" class="mt-4 text-sm text-mist/50"></div>
      </div>

      <div class="cortex-card rounded-[1.75rem] p-5">
        <div class="flex items-start justify-between">
          <div>
            <p class="font-mono text-[10px] uppercase tracking-[0.24em] text-mist/50">Full Reset</p>
            <h3 class="text-lg font-semibold text-white mt-1">Reset All Persisted Data</h3>
            <p class="text-sm text-mist/60 mt-2 max-w-md">
              Clears Kuzu graph storage, LanceDB article memory, vault bank data, generated views,
              and local log files. Vault macro notes and repo files are preserved.
            </p>
            <p class="text-xs text-flare/70 mt-2">This action cannot be undone. Re-bootstrap and re-ingest to rebuild.</p>
          </div>
          <button id="resetAllBtn" class="cortex-action px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.2em] text-flare border border-flare/30 hover:bg-flare/10 transition flex-shrink-0 ml-6">
            Full Reset
          </button>
        </div>
        <div id="resetAllStatus" class="mt-4 text-sm text-mist/50"></div>
      </div>
    </div>
  `;

  container.querySelector("#resetNewsBtn").addEventListener("click", async () => {
    const btn = container.querySelector("#resetNewsBtn");
    const status = container.querySelector("#resetStatus");

    if (!confirm("This will delete ALL news, impacts, alerts, and signals from the graph. Are you sure?")) return;

    btn.disabled = true;
    btn.textContent = "Resetting...";
    status.textContent = "";

    try {
      const res = await requestJson("/api/v2/news/reset", { method: "POST" });
      status.innerHTML = `<span class="text-cyan">${res.message}</span>`;
      btn.textContent = "Done";
    } catch (err) {
      status.innerHTML = `<span class="text-flare">${err.message}</span>`;
      btn.disabled = false;
      btn.textContent = "Reset News";
    }
  });

  container.querySelector("#resetAllBtn").addEventListener("click", async () => {
    const btn = container.querySelector("#resetAllBtn");
    const status = container.querySelector("#resetAllStatus");

    if (!confirm("This will delete all persisted graph, LanceDB, vault bank, projection, and log data. Are you sure?")) return;

    btn.disabled = true;
    btn.textContent = "Resetting...";
    status.textContent = "";

    try {
      const res = await requestJson("/api/v2/reset/full", { method: "POST" });
      invalidateCache("/api/");
      chatHistory = [];
      status.innerHTML = `<span class="text-cyan">${res.message}</span>`;
      btn.textContent = "Done";
    } catch (err) {
      status.innerHTML = `<span class="text-flare">${err.message}</span>`;
      btn.disabled = false;
      btn.textContent = "Full Reset";
    }
  });
}

async function refreshCrawlStatus() {
  try {
    const res = await requestJson("/api/crawl/status");
    updateCrawlUI(res);
  } catch (_) {}
}

function updateCrawlUI(status) {
  const stateEl = container?.querySelector("#crawlState");
  if (stateEl) stateEl.textContent = status.status || "idle";

  const log = container?.querySelector("#riskLog");
  const alerts = container?.querySelector("#riskAlerts");
  if (log && status.result?.log?.length) {
    log.innerHTML = status.result.log.map((e) => `
      <div class="${cardClass}">
        <div class="flex justify-between"><strong class="text-white">Step ${e.step}</strong><span class="text-mist/40">${e.action}</span></div>
        <p class="text-xs text-mist/50 mt-1">${e.url}</p>
      </div>
    `).join("");
  }
  if (alerts && status.result?.alerts?.length) {
    alerts.innerHTML = status.result.alerts.map((a) => `
      <div class="${cardClass}">
        <div class="flex justify-between"><strong class="text-white">${a.bank} → ${a.borrower}</strong><span class="text-flare">${Number(a.risk_score || 0).toFixed(4)}</span></div>
        <p class="text-xs text-mist/50 mt-1">${a.summary || ""}</p>
      </div>
    `).join("");
  }
}
