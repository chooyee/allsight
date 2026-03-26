const state = {
  summary: null,
  graph: null,
  crawl: null,
  cy: null,
  chatHistory: [],
  crawlMode: "risk", // "risk" or "osint"
};

const elements = {
  topStats: document.querySelector("#topStats"),
  summaryMetrics: document.querySelector("#summaryMetrics"),
  bankCards: document.querySelector("#bankCards"),
  recentNews: document.querySelector("#recentNews"),
  recentImpacts: document.querySelector("#recentImpacts"),
  newsForm: document.querySelector("#newsForm"),
  investigationForm: document.querySelector("#investigationForm"),
  crawlForm: document.querySelector("#crawlForm"),
  chatForm: document.querySelector("#chatForm"),
  chatInput: document.querySelector("#chatInput"),
  chatTranscript: document.querySelector("#chatTranscript"),
  chatStatus: document.querySelector("#chatStatus"),
  chatKuzuEvidence: document.querySelector("#chatKuzuEvidence"),
  chatLanceEvidence: document.querySelector("#chatLanceEvidence"),
  chatPromptChips: document.querySelector("#chatPromptChips"),
  newsStatus: document.querySelector("#newsStatus"),
  investigationStatus: document.querySelector("#investigationStatus"),
  crawlStatus: document.querySelector("#crawlStatus"),
  investigationResult: document.querySelector("#investigationResult"),
  nodeInspector: document.querySelector("#nodeInspector"),
  crawlLog: document.querySelector("#crawlLog"),
  crawlAlerts: document.querySelector("#crawlAlerts"),
  crawlStateBadge: document.querySelector("#crawlStateBadge"),
  crawlOutputTitle: document.querySelector("#crawlOutputTitle"),
  crawlSubmitBtn: document.querySelector("#crawlSubmitBtn"),
  cyGraph: document.querySelector("#cyGraph"),
  refreshDashboardButton: document.querySelector("#refreshDashboardButton"),
  heroRefreshButton: document.querySelector("#heroRefreshButton"),
  refreshCrawlButton: document.querySelector("#refreshCrawlButton"),
  fitGraphButton: document.querySelector("#fitGraphButton"),
  modeRisk: document.querySelector("#modeRisk"),
  modeOsint: document.querySelector("#modeOsint"),
  osintFields: document.querySelector("#osintFields"),
  riskFields: document.querySelector("#riskFields"),
};

const cardClass = "rounded-[1.35rem] border border-line bg-dusk/80 p-4 shadow-sm";

function setStatus(element, message, isError = false) {
  element.textContent = message;
  element.className = `min-h-[1.5rem] text-sm ${isError ? "text-flare" : "text-mist/70"}`;
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await response.json() : { error: await response.text() };
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function renderEmptyCard(message) {
  return `<article class="${cardClass}"><p class="text-sm leading-6 text-mist/70">${message}</p></article>`;
}

function renderCards(target, items, renderItem, emptyMessage) {
  target.innerHTML = items.length ? items.map(renderItem).join("") : renderEmptyCard(emptyMessage);
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString();
}

function formatExposure(value) {
  const amount = Number(value || 0);
  if (amount >= 1e9) return `RM${(amount / 1e9).toFixed(2)}B`;
  if (amount >= 1e6) return `RM${(amount / 1e6).toFixed(0)}M`;
  return `RM${formatNumber(amount)}`;
}

function renderHeroStats(summary) {
  const metrics = [
    ["Monitored Banks", summary.totals.banks],
    ["Active Alerts", summary.totals.alerts],
    ["Impact Nodes", summary.totals.impacts],
    ["Stored News", summary.totals.newsEvents],
  ];

  elements.topStats.innerHTML = metrics.map(([label, value], index) => {
    const accents = ["text-flare", "text-cyan", "text-acid", "text-cyan/80"];
    return `
      <article class="rounded-[1.5rem] border border-line bg-dusk/70 p-4">
        <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-mist/70">${label}</p>
        <div class="mt-3 flex items-end justify-between gap-3">
          <strong class="font-display text-4xl tracking-[-0.04em] ${accents[index]}">${formatNumber(value)}</strong>
          <span class="text-xs uppercase tracking-[0.18em] text-mist/70">Live</span>
        </div>
      </article>
    `;
  }).join("");
}

function renderMetricCards(summary) {
  const metrics = [
    ["Institutions", summary.totals.banks, "text-flare"],
    ["Sectors", summary.totals.sectors, "text-cyan"],
    ["Nodes", summary.totals.nodes, "text-cyan/80"],
    ["Edges", summary.totals.edges, "text-acid"],
    ["Alerts", summary.totals.alerts, "text-flare"],
    ["Impact Assessments", summary.totals.impacts, "text-flare"],
  ];

  elements.summaryMetrics.innerHTML = metrics.map(([label, value, accent]) => `
    <article class="rounded-[1.35rem] border border-line bg-dusk/80 p-4">
      <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-mist/70">${label}</p>
      <div class="mt-3 flex items-end justify-between">
        <strong class="font-display text-3xl tracking-[-0.04em] ${accent}">${formatNumber(value)}</strong>
        <span class="text-xs text-mist/70">Now</span>
      </div>
    </article>
  `).join("");
}

function renderBankCards(summary) {
  renderCards(
    elements.bankCards,
    summary.banks,
    (bank) => `
      <article class="${cardClass}">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h4 class="font-display text-xl tracking-[-0.03em] text-white">${bank.name}</h4>
            <p class="mt-1 text-sm text-mist/70">${bank.borrowerCount} borrowers tracked</p>
          </div>
          <span class="rounded-full bg-flare/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-flare">${bank.alertCount} alert(s)</span>
        </div>
        <div class="mt-4 grid gap-2 text-sm text-mist/70">
          ${bank.latestAlert ? `<p>Latest score: <span class="font-semibold text-white">${bank.latestAlert.risk_score}</span></p>` : "<p>No alert memo stored yet.</p>"}
        </div>
      </article>
    `,
    "No banks onboarded yet."
  );
}

function renderRecentNews(summary) {
  renderCards(
    elements.recentNews,
    summary.recentNews,
    (news) => `
      <article class="${cardClass}">
        <h4 class="font-display text-lg tracking-[-0.03em] text-white">${news.title}</h4>
        <p class="mt-2 text-sm text-mist/70">${news.source} • ${news.date}</p>
        <p class="mt-3 text-sm text-mist/70">Sentiment: ${news.sentiment_score ?? "n/a"}</p>
      </article>
    `,
    "No news stored yet."
  );
}

function renderRecentImpacts(summary) {
  renderCards(
    elements.recentImpacts,
    summary.recentImpacts || [],
    (impact) => `
      <article class="${cardClass}">
        <div class="flex flex-wrap items-center gap-2">
          <span class="rounded-full bg-acid/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-acid">${impact.category}</span>
          <span class="rounded-full bg-cyan/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan/80">${impact.severity}</span>
        </div>
        <h4 class="mt-3 font-display text-lg tracking-[-0.03em] text-white">${impact.title}</h4>
        <p class="mt-2 text-sm text-mist/70">${impact.basel_lens}</p>
      </article>
    `,
    "No impact assessments stored yet."
  );
}

function toCytoscapeElements(graph) {
  const nodes = graph.nodes.map((node) => ({
    data: { id: node.id, label: node.label, type: node.type, ...node.meta },
    classes: node.type,
  }));
  const edges = graph.edges.map((edge) => ({
    data: { id: edge.id, source: edge.source, target: edge.target, type: edge.type, ...edge },
    classes: edge.type,
  }));
  return [...nodes, ...edges];
}

function renderGraph(graph) {
  const graphElements = toCytoscapeElements(graph);
  try {
    if (!state.cy) {
      state.cy = window.cytoscape({
        container: elements.cyGraph,
        elements: graphElements,
        layout: { name: "cose", animate: false, padding: 36 },
        style: [
        {
          selector: "node",
          style: {
            label: "data(label)",
            color: "#edf0f7",
            "font-size": 11,
            "font-family": "IBM Plex Sans",
            "text-wrap": "wrap",
            "text-max-width": 92,
            "text-valign": "bottom",
            "text-margin-y": 10,
            width: 30,
            height: 30,
            "background-color": "#7c6aef",
            "border-width": 2,
            "border-color": "rgba(124, 106, 239, 0.4)",
          },
        },
        { selector: "node.borrower", style: { "background-color": "#22c993" } },
        { selector: "node.sector", style: { "background-color": "#f5a623" } },
        { selector: "node.news", style: { "background-color": "#f5516b", shape: "round-rectangle", width: 40, height: 36 } },
        { selector: "node.impact", style: { "background-color": "#4a9af5", shape: "diamond", width: 36, height: 36 } },
        { selector: "node.alert", style: { "background-color": "#ff4d6d", shape: "hexagon", width: 40, height: 40 } },
        { selector: "node.signal", style: { "background-color": "#ffd166", shape: "tag", width: 34, height: 30 } },
        { selector: "node.memory-pointer", style: { "background-color": "#9aa5b1", shape: "rectangle", width: 42, height: 26 } },
        { selector: "node.personnel", style: { "background-color": "#e066ff", shape: "ellipse", width: 28, height: 28 } },
        { selector: "node.partner", style: { "background-color": "#66ccff", shape: "round-rectangle", width: 34, height: 30 } },
        { selector: "node.subsidiary", style: { "background-color": "#ff9966", shape: "round-triangle", width: 32, height: 32 } },
        { selector: "node.osint-event", style: { "background-color": "#99ff66", shape: "star", width: 32, height: 32 } },
        {
          selector: "edge",
          style: {
            width: 2,
            "line-color": "rgba(124, 106, 239, 0.4)",
            "target-arrow-color": "rgba(124, 106, 239, 0.4)",
            "curve-style": "bezier",
            opacity: 0.9,
          },
        },
        { selector: "edge.bank-borrower", style: { "line-color": "rgba(124, 106, 239, 0.65)", width: 3 } },
        { selector: "edge.bank-sector", style: { "line-color": "rgba(34, 201, 147, 0.55)" } },
        { selector: "edge.borrower-news", style: { "line-color": "rgba(245, 81, 107, 0.55)" } },
        { selector: "edge.news-sector", style: { "line-color": "rgba(245, 166, 35, 0.55)", "line-style": "dashed" } },
        { selector: "edge.impact-borrower, edge.impact-institution", style: { "line-color": "rgba(74, 154, 245, 0.4)", "line-style": "dotted" } },
        { selector: "edge.borrower-signal", style: { "line-color": "rgba(255, 209, 102, 0.75)", width: 2 } },
        { selector: "edge.signal-news", style: { "line-color": "rgba(255, 209, 102, 0.5)", "line-style": "dashed" } },
        { selector: "edge.bank-alert", style: { "line-color": "rgba(255, 77, 109, 0.75)", width: 3 } },
        { selector: "edge.alert-borrower, edge.alert-news", style: { "line-color": "rgba(255, 77, 109, 0.5)", "line-style": "dotted" } },
        { selector: "edge.news-pointer", style: { "line-color": "rgba(154, 165, 177, 0.6)", "line-style": "dashed", width: 2 } },
        { selector: "edge.bank-personnel", style: { "line-color": "rgba(224, 102, 255, 0.55)" } },
        { selector: "edge.bank-partner", style: { "line-color": "rgba(102, 204, 255, 0.55)" } },
        { selector: "edge.bank-subsidiary", style: { "line-color": "rgba(255, 153, 102, 0.55)" } },
        { selector: "edge.bank-osint-event", style: { "line-color": "rgba(153, 255, 102, 0.55)", "line-style": "dashed" } },
        { selector: ":selected", style: { "border-color": "#a394ff", "border-width": 4 } },
        ],
      });

      state.cy.on("tap", "node", async (event) => {
        const nodeId = event.target.id();
        await inspectNode(nodeId, event.target.data());
      });
    } else {
      state.cy.elements().remove();
      state.cy.add(graphElements);
      state.cy.layout({ name: "cose", animate: false, padding: 36 }).run();
    }
  } catch (error) {
    console.error("[graph] Failed to render Cytoscape graph:", error);
    setStatus(elements.newsStatus, `Graph render failed: ${error.message}`, true);
  }
}

async function inspectNode(nodeId, nodeData = null) {
  const neighborhood = await requestJson(`/api/dashboard/nodes/${encodeURIComponent(nodeId)}`);
  const payload = nodeData || neighborhood.nodes.find((node) => node.id === nodeId);
  elements.nodeInspector.innerHTML = `
    <article class="${cardClass}">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h4 class="font-display text-xl tracking-[-0.03em] text-white">${payload?.label || nodeId}</h4>
          <p class="mt-2 text-sm text-mist/70">Neighborhood nodes: ${neighborhood.nodes.length}</p>
          <p class="text-sm text-mist/70">Neighborhood edges: ${neighborhood.edges.length}</p>
        </div>
        <span class="rounded-full bg-night px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-mist/70">${payload?.type || "node"}</span>
      </div>
      <pre class="mt-4 rounded-2xl bg-night/80 p-3 text-xs leading-6 text-mist/70">${JSON.stringify(payload || {}, null, 2)}</pre>
    </article>
  `;
}

function renderInvestigationResult(result) {
  const brief = result?.brief || {};
  const retrieval = result?.retrieval || {};
  elements.investigationResult.innerHTML = `
    <article class="${cardClass}">
      <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-mist/70">Summary</p>
      <p class="mt-3 text-sm leading-6 text-mist/70">${brief.summary || "No summary available."}</p>
    </article>
    <article class="${cardClass}">
      <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-mist/70">Risk signals</p>
      <ul class="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-mist/70">${(brief.riskSignals || []).map((line) => `<li>${line}</li>`).join("") || "<li>No signals returned.</li>"}</ul>
    </article>
    <article class="${cardClass}">
      <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-mist/70">Systemic implications</p>
      <ul class="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-mist/70">${(brief.systemicImplications || []).map((line) => `<li>${line}</li>`).join("") || "<li>No systemic implications returned.</li>"}</ul>
    </article>
    <article class="${cardClass}">
      <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-mist/70">Retrieved context</p>
      <div class="mt-3 grid gap-2 text-sm text-mist/70">
        <p>Matched borrowers: <span class="font-semibold text-white">${retrieval.totals?.matchedBorrowers || 0}</span></p>
        <p>Exposed bank links: <span class="font-semibold text-white">${retrieval.totals?.exposedBanks || 0}</span></p>
        <p>Prior alerts: <span class="font-semibold text-white">${retrieval.totals?.priorAlerts || 0}</span></p>
        <p>Similar news hits: <span class="font-semibold text-white">${retrieval.totals?.similarNews || 0}</span></p>
      </div>
    </article>
  `;
}

function renderCrawlStatus(status) {
  state.crawl = status;
  elements.crawlStateBadge.textContent = status.status;
  renderCards(
    elements.crawlLog,
    status.result?.log || [],
    (entry) => `
      <article class="${cardClass}">
        <div class="flex items-center justify-between gap-3">
          <h4 class="font-display text-lg tracking-[-0.03em] text-white">Step ${entry.step}</h4>
          <span class="rounded-full bg-night px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-mist/70">${entry.action}</span>
        </div>
        <p class="mt-3 text-sm leading-6 text-mist/70">${entry.url}</p>
        <p class="mt-2 text-sm leading-6 text-mist/70">${entry.reasoning || "No reasoning recorded."}</p>
      </article>
    `,
    "No crawl steps yet."
  );

  if (state.crawlMode === "osint") {
    renderOsintOutput(status);
  } else {
    renderCards(
      elements.crawlAlerts,
      status.result?.alerts || [],
      (alert) => `
        <article class="${cardClass}">
          <div class="flex items-center justify-between gap-3">
            <h4 class="font-display text-lg tracking-[-0.03em] text-white">${alert.bank} → ${alert.borrower}</h4>
            <span class="rounded-full bg-flare/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-flare">${Number(alert.risk_score || 0).toFixed(4)}</span>
          </div>
          <p class="mt-3 text-sm leading-6 text-mist/70">${alert.summary}</p>
        </article>
      `,
      status.error || "No crawl alerts yet."
    );
  }
}

function renderOsintOutput(status) {
  const intel = status.result?.intel;
  if (!intel) {
    elements.crawlAlerts.innerHTML = renderEmptyCard(status.error || "No OSINT intel yet.");
    return;
  }

  const sections = [];

  if (intel.personnel.length > 0) {
    sections.push(`
      <article class="${cardClass}">
        <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan">Personnel (${intel.personnel.length})</p>
        <div class="mt-3 grid gap-2">
          ${intel.personnel.map((p) => `
            <div class="flex items-start justify-between gap-2 text-sm">
              <div>
                <span class="font-semibold text-white">${p.name}</span>
                <span class="text-mist/70"> — ${p.role || "Unknown role"}</span>
              </div>
            </div>
            ${p.context ? `<p class="text-xs text-mist/50 mt-1">${p.context}</p>` : ""}
          `).join("")}
        </div>
      </article>
    `);
  }

  if (intel.partners.length > 0) {
    sections.push(`
      <article class="${cardClass}">
        <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-acid">Partners (${intel.partners.length})</p>
        <div class="mt-3 grid gap-2">
          ${intel.partners.map((p) => `
            <div class="text-sm">
              <span class="font-semibold text-white">${p.name}</span>
              <span class="rounded-full bg-acid/10 px-2 py-0.5 ml-2 text-[10px] uppercase tracking-[0.18em] text-acid">${p.relationship || "partner"}</span>
            </div>
            ${p.context ? `<p class="text-xs text-mist/50 mt-1">${p.context}</p>` : ""}
          `).join("")}
        </div>
      </article>
    `);
  }

  if (intel.subsidiaries.length > 0) {
    sections.push(`
      <article class="${cardClass}">
        <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-flare">Subsidiaries (${intel.subsidiaries.length})</p>
        <div class="mt-3 grid gap-2">
          ${intel.subsidiaries.map((s) => `
            <div class="text-sm">
              <span class="font-semibold text-white">${s.name}</span>
              <span class="rounded-full bg-flare/10 px-2 py-0.5 ml-2 text-[10px] uppercase tracking-[0.18em] text-flare">${s.type || "subsidiary"}</span>
            </div>
            ${s.context ? `<p class="text-xs text-mist/50 mt-1">${s.context}</p>` : ""}
          `).join("")}
        </div>
      </article>
    `);
  }

  if (intel.events.length > 0) {
    sections.push(`
      <article class="${cardClass}">
        <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-mist">Events (${intel.events.length})</p>
        <div class="mt-3 grid gap-2">
          ${intel.events.map((e) => `
            <div class="text-sm">
              <span class="rounded-full bg-white/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.18em] text-mist">${e.type}</span>
              <p class="mt-1 text-mist/70">${e.summary}</p>
            </div>
          `).join("")}
        </div>
      </article>
    `);
  }

  elements.crawlAlerts.innerHTML = sections.length > 0
    ? sections.join("")
    : renderEmptyCard("No OSINT intel extracted yet.");
}

function renderChatMessages() {
  if (state.chatHistory.length === 0) {
    elements.chatTranscript.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;text-align:center;gap:0.75rem">
        <svg class="h-10 w-10 text-mist/40" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"/></svg>
        <p class="text-sm leading-6 text-mist/50">Start a conversation or pick a prompt chip above.</p>
      </div>
    `;
    return;
  }

  elements.chatTranscript.innerHTML = state.chatHistory.map((message) => {
    const isUser = message.role === "user";
    const bubbleClass = isUser
      ? "ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-flare px-4 py-3 text-sm leading-7 text-white shadow-md shadow-flare/20"
      : "mr-auto max-w-[90%] rounded-2xl rounded-bl-sm border border-line bg-night px-4 py-3 text-sm leading-7 text-white shadow-sm";
    const labelClass = isUser ? "text-right text-mist" : "text-left text-mist/70";
    const label = isUser ? "You" : "AllSight";
    return `
      <div>
        <p class="mb-1 text-[11px] font-semibold uppercase tracking-[0.22em] ${labelClass}">${label}</p>
        <div class="${bubbleClass}" style="overflow-wrap:break-word;word-break:break-word">${message.content.replace(/\n/g, "<br />")}</div>
      </div>
    `;
  }).join("");

  elements.chatTranscript.scrollTop = elements.chatTranscript.scrollHeight;
}

function renderEvidenceList(target, evidenceItems, emptyMessage, formatter) {
  if (evidenceItems.length === 0) {
    target.innerHTML = renderEmptyCard(emptyMessage);
    return;
  }

  target.innerHTML = evidenceItems.map(formatter).join("");
}

function renderChatEvidence(evidence = []) {
  const kuzuEvidence = evidence.filter((item) => item.tool === "query_kuzu");
  const lanceEvidence = evidence.filter((item) => item.tool === "search_lancedb_news");

  renderEvidenceList(
    elements.chatKuzuEvidence,
    kuzuEvidence,
    "No graph queries executed yet.",
    (item) => {
      const rows = Array.isArray(item.output) ? item.output : [];
      return `
        <article class="${cardClass}">
          <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-mist/70">Cypher</p>
          <pre class="mt-3 rounded-2xl bg-night/80 p-3 text-xs leading-6 text-mist/70">${item.input.query || JSON.stringify(item.input, null, 2)}</pre>
          <div class="mt-3 grid gap-2 text-sm text-mist/70">
            ${rows.length ? rows.slice(0, 5).map((row) => `<pre class="rounded-2xl bg-dusk/90 p-3 text-xs leading-6 text-mist/70">${JSON.stringify(row, null, 2)}</pre>`).join("") : "<p>No rows returned.</p>"}
          </div>
        </article>
      `;
    }
  );

  renderEvidenceList(
    elements.chatLanceEvidence,
    lanceEvidence,
    "No LanceDB searches executed yet.",
    (item) => {
      const results = Array.isArray(item.output) ? item.output : [];
      return `
        <article class="${cardClass}">
          <p class="text-[11px] font-semibold uppercase tracking-[0.22em] text-mist/70">Query</p>
          <p class="mt-2 text-sm leading-6 text-white">${item.input.queryText}</p>
          <div class="mt-3 grid gap-3">
            ${results.length ? results.slice(0, 4).map((result) => `
              <div class="rounded-2xl bg-dusk/90 p-3">
                <p class="font-display text-base tracking-[-0.03em] text-white">${result.title}</p>
                <p class="mt-1 text-xs uppercase tracking-[0.18em] text-mist/70">${result.source} • ${result.date}</p>
                <p class="mt-2 text-sm leading-6 text-mist/70">${result.excerpt || "No excerpt available."}</p>
              </div>
            `).join("") : "<p class=\"text-sm text-mist/70\">No similar articles returned.</p>"}
          </div>
        </article>
      `;
    }
  );
}

async function loadDashboard() {
  const [summary, graph, crawl] = await Promise.all([
    requestJson("/api/dashboard/summary"),
    requestJson("/api/dashboard/graph"),
    requestJson("/api/crawl/status"),
  ]);

  state.summary = summary;
  state.graph = graph;
  renderHeroStats(summary);
  renderMetricCards(summary);
  renderBankCards(summary);
  renderRecentNews(summary);
  renderRecentImpacts(summary);
  renderGraph(graph);
  renderCrawlStatus(crawl);
}

async function handleNewsSubmit(event) {
  event.preventDefault();
  setStatus(elements.newsStatus, "Ingesting article and writing graph impacts...");
  const payload = Object.fromEntries(new FormData(elements.newsForm).entries());
  try {
    const response = await requestJson("/api/news/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    renderInvestigationResult(response.investigation);
    setStatus(elements.newsStatus, `Stored successfully. Alerts generated: ${response.alerts.length}`);
    await loadDashboard();
  } catch (error) {
    setStatus(elements.newsStatus, error.message, true);
  }
}

async function handleInvestigationSubmit(event) {
  event.preventDefault();
  setStatus(elements.investigationStatus, "Running graph-RAG investigation...");
  const payload = Object.fromEntries(new FormData(elements.investigationForm).entries());
  try {
    const result = await requestJson("/api/investigations/article", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    renderInvestigationResult(result);
    setStatus(elements.investigationStatus, "Investigation complete.");
  } catch (error) {
    setStatus(elements.investigationStatus, error.message, true);
  }
}

async function refreshCrawlStatus() {
  try {
    const endpoint = state.crawlMode === "osint" ? "/api/osint/status" : "/api/crawl/status";
    const status = await requestJson(endpoint);
    if (status.status !== "idle") {
      console.log(`[${state.crawlMode.toUpperCase()}] status poll:`, status.status, "jobId:", status.jobId);
    }
    renderCrawlStatus(status);
  } catch (error) {
    console.error(`[${state.crawlMode.toUpperCase()}] status poll FAILED:`, error.message);
    setStatus(elements.crawlStatus, error.message, true);
  }
}

async function handleCrawlSubmit(event) {
  event.preventDefault();

  if (state.crawlMode === "osint") {
    await handleOsintSubmit();
  } else {
    await handleRiskCrawlSubmit();
  }
}

async function handleRiskCrawlSubmit() {
  setStatus(elements.crawlStatus, "Starting risk crawl job...");
  const form = new FormData(elements.crawlForm);
  const payload = {
    startUrls: String(form.get("startUrls") || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
    maxSteps: Number(form.get("maxSteps") || 12),
    delayMs: Number(form.get("delayMs") || 800),
    region_focus: form.getAll("region_focus"),
  };

  console.log("[RISK-CRAWL] payload:", JSON.stringify(payload, null, 2));

  try {
    const status = await requestJson("/api/crawl/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    renderCrawlStatus(status);
    setStatus(elements.crawlStatus, "Risk crawl job started.");
  } catch (error) {
    setStatus(elements.crawlStatus, error.message, true);
  }
}

async function handleOsintSubmit() {
  const form = new FormData(elements.crawlForm);
  const targetBank = String(form.get("targetBank") || "").trim();

  if (!targetBank) {
    setStatus(elements.crawlStatus, "Target bank name is required for OSINT mode.", true);
    return;
  }

  setStatus(elements.crawlStatus, `Starting OSINT crawl for "${targetBank}"...`);
  const payload = {
    targetBank,
    startUrls: String(form.get("startUrls") || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
    maxSteps: Number(form.get("maxSteps") || 12),
    delayMs: Number(form.get("delayMs") || 800),
  };

  console.log("[OSINT] payload:", JSON.stringify(payload, null, 2));

  try {
    const status = await requestJson("/api/osint/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    renderCrawlStatus(status);
    setStatus(elements.crawlStatus, `OSINT crawl started for "${targetBank}".`);
  } catch (error) {
    setStatus(elements.crawlStatus, error.message, true);
  }
}

async function handleChatSubmit(event) {
  event.preventDefault();
  const message = elements.chatInput.value.trim();
  if (!message) {
    setStatus(elements.chatStatus, "Enter a question for the analyst chat.", true);
    return;
  }

  state.chatHistory.push({ role: "user", content: message });
  renderChatMessages();
  elements.chatInput.value = "";
  setStatus(elements.chatStatus, "Querying Kuzu and LanceDB...");

  try {
    const response = await requestJson("/api/chat/graph", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, history: state.chatHistory.slice(-6) }),
    });

    state.chatHistory.push({ role: "assistant", content: response.answer });
    renderChatMessages();
    renderChatEvidence(response.evidence || []);
    setStatus(elements.chatStatus, `Answered with ${response.model}.`);
  } catch (error) {
    state.chatHistory.push({ role: "assistant", content: `I hit an error while querying the graph: ${error.message}` });
    renderChatMessages();
    setStatus(elements.chatStatus, error.message, true);
  }
}

function wirePromptChips() {
  elements.chatPromptChips.querySelectorAll("[data-prompt]").forEach((button) => {
    button.addEventListener("click", () => {
      elements.chatInput.value = button.dataset.prompt;
      elements.chatInput.focus();
    });
  });
}

function setCrawlMode(mode) {
  state.crawlMode = mode;

  const activeClass = "rounded-full border border-cyan/40 bg-cyan/15 px-5 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-cyan transition hover:bg-cyan/25";
  const inactiveClass = "rounded-full border border-line bg-white/5 px-5 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-mist/70 transition hover:bg-white/10";

  if (mode === "osint") {
    elements.modeOsint.className = `crawl-mode-btn ${activeClass}`;
    elements.modeRisk.className = `crawl-mode-btn ${inactiveClass}`;
    elements.osintFields.classList.remove("hidden");
    elements.riskFields.classList.add("hidden");
    elements.crawlSubmitBtn.textContent = "Start OSINT";
    elements.crawlOutputTitle.textContent = "OSINT intelligence";
  } else {
    elements.modeRisk.className = `crawl-mode-btn ${activeClass}`;
    elements.modeOsint.className = `crawl-mode-btn ${inactiveClass}`;
    elements.osintFields.classList.add("hidden");
    elements.riskFields.classList.remove("hidden");
    elements.crawlSubmitBtn.textContent = "Start crawl";
    elements.crawlOutputTitle.textContent = "Generated alerts";
  }

  // Refresh status for the selected mode
  refreshCrawlStatus().catch(() => {});
}

function seedForms() {
  const today = new Date().toISOString().slice(0, 10);
  elements.newsForm.querySelector('[name="date"]').value = today;
  elements.newsForm.querySelector('[name="source"]').value = "Manual Review";
  elements.investigationForm.querySelector('[name="title"]').value = "Construction borrower faces payment delays";
  elements.investigationForm.querySelector('[name="body"]').value = "Company X faces delayed contractor payments and refinancing pressure in the construction sector.";
}

// Wire up mode toggle buttons
elements.modeRisk.addEventListener("click", () => setCrawlMode("risk"));
elements.modeOsint.addEventListener("click", () => setCrawlMode("osint"));

elements.newsForm.addEventListener("submit", handleNewsSubmit);
elements.investigationForm.addEventListener("submit", handleInvestigationSubmit);
elements.crawlForm.addEventListener("submit", handleCrawlSubmit);
elements.chatForm.addEventListener("submit", handleChatSubmit);
elements.refreshDashboardButton.addEventListener("click", () => loadDashboard().catch((error) => setStatus(elements.newsStatus, error.message, true)));
elements.heroRefreshButton.addEventListener("click", () => loadDashboard().catch((error) => setStatus(elements.newsStatus, error.message, true)));
elements.refreshCrawlButton.addEventListener("click", refreshCrawlStatus);
elements.fitGraphButton.addEventListener("click", () => state.cy?.fit());

seedForms();
wirePromptChips();
renderChatMessages();
renderChatEvidence();
loadDashboard().catch((error) => setStatus(elements.newsStatus, error.message, true));

setInterval(() => {
  refreshCrawlStatus().catch(() => {});
}, 5000);
