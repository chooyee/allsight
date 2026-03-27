import OpenAI from "openai";
import path from "path";
import { initGraph } from "../graph/graphClient.js";
import { getBankBorrowers, getBankSectors } from "../graph/graphQueries.js";
import { runGraphRagAlertFlow } from "../rag/graphRag.js";
import { evaluateRisk } from "../risk/riskEngine.js";
import { listBanks, listSectorSummaries, listBorrowerDossiers } from "../vault/vaultReader.js";
import {
  loadInstructionBundle,
  loadSkillDocument,
  renderInstructionBundle,
} from "../agents/folderFramework.js";
import { PATHS, LLM, isReasoningModel, slugify } from "../utils/config.js";
import { crawlLog, crawlDebug, crawlWarn, crawlError } from "../utils/crawlLogger.js";
import {
  initBrowser,
  closeBrowser,
  newPage,
  navigateTo,
  getPageSummary,
  extractArticleByUrl,
  clickLink,
  search,
} from "./scraper.js";
import { tavilyDiscoverArticles, tavilySearch, buildTavilyFallbackArticle, isTavilyAvailable } from "./tavilyClient.js";

const AGENT_MODEL = LLM.model;

let openai = null;

function getOpenAI() {
  if (openai) return openai;
  const hasKey = !!process.env.OPENAI_API_KEY;
  crawlDebug("crawlAgent", `Initializing OpenAI client (API key present: ${hasKey})`);
  openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return openai;
}

/**
 * Map an impact category to a top-level Basel III pillar.
 * @param {string} category
 * @returns {"Credit"|"Market"|"Operational"}
 */
function toBaselIIICategory(category) {
  switch (category) {
    case "credit_deterioration":
    case "sector_stress":
    case "capital_buffer_pressure":
      return "Credit";
    case "liquidity_pressure":
      return "Market";
    default:
      return "Operational";
  }
}

/**
 * Heuristic confidence score (0–1) for how well a borrower name
 * matches an article's content.
 * @param {{ title?: string, body?: string }} article
 * @param {string} borrowerName
 * @returns {number}
 */
function computeEntityConfidence(article, borrowerName) {
  const name = borrowerName.toLowerCase();
  if (article.title?.toLowerCase().includes(name)) return 0.95;
  const body = article.body?.toLowerCase() || "";
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const count = (body.match(new RegExp(escaped, "g")) || []).length;
  if (count >= 3) return 0.85;
  if (count >= 1) return 0.70;
  return 0.60;
}

/**
 * Build the system prompt for the crawl agent.
 * Dynamic values are injected into the skill-local markdown template.
 */
function buildSystemPrompt(borrowers, sectors, frameworkInstructions, promptTemplate) {
  const borrowerList = borrowers
    .map((b) => `- ${b.borrower} (sector: ${b.sector}, exposure: RM${(b.exposure / 1e6).toFixed(0)}M)`)
    .join("\n");

  const sectorList = [...new Set(sectors)].map((s) => `- ${s}`).join("\n");

  crawlDebug("crawlAgent", "buildSystemPrompt — injected values", {
    borrowerCount: borrowers.length,
    borrowerList: borrowerList || "(empty)",
    sectorList: sectorList || "(empty)",
  });

  const renderedPrompt = promptTemplate
    .replace("{{MONITORED_BORROWERS}}", borrowerList || "None loaded yet.")
    .replace("{{MONITORED_SECTORS}}", sectorList || "None loaded yet.");

  return `${frameworkInstructions}\n\n${renderedPrompt}`;
}

/**
 * Parse search keywords from a search results URL (e.g. ?keywords=maybank).
 * Returns the keyword string or null.
 */
function parseSearchKeywords(url) {
  try {
    const u = new URL(url);
    return u.searchParams.get("keywords") || u.searchParams.get("q") || u.searchParams.get("query") || null;
  } catch {
    return null;
  }
}

/**
 * Format the current page state as a user message for GPT.
 * Filters out already-visited URLs from the link list to prevent revisits.
 */
function formatPageContext(pageSummary, history, extractedCount, visitedUrls) {
  const visitedList = [...visitedUrls].join("\n  ");

  // Filter out links the agent has already visited
  const freshLinks = pageSummary.links.filter((l) => !visitedUrls.has(l.href));
  const skippedCount = pageSummary.links.length - freshLinks.length;

  const linkList = freshLinks
    .map((l, i) => `  [${i}] "${l.text}" → ${l.href}`)
    .join("\n");

  // Detect if this is a search results page with a keyword filter
  const searchKeyword = parseSearchKeywords(pageSummary.url);
  const searchContext = searchKeyword
    ? `\n\n## Search Context\nThis is a search results page filtered by keyword: "${searchKeyword}". All articles listed on this page are related to "${searchKeyword}".`
    : "";

  return `## Current Page
URL: ${pageSummary.url}
Title: ${pageSummary.title}
Has article content: ${pageSummary.hasArticle}
${pageSummary.articlePreview ? `Preview: ${pageSummary.articlePreview.slice(0, 300)}` : ""}${searchContext}

## Visible Links (${freshLinks.length} new, ${skippedCount} already visited — filtered out)
${linkList || "  No new links found."}

## Session State
Steps taken: ${history.length}
Articles extracted: ${extractedCount}
Visited URLs:
  ${visitedList || "None yet"}

What is your next action?`;
}

/**
 * Call GPT to decide the next crawl action.
 *
 * @returns {{ action: string, params: object, reasoning: string }}
 */
async function decideAction(systemPrompt, pageSummary, history, extractedCount, visitedUrls) {
  const client = getOpenAI();
  const userMessage = formatPageContext(pageSummary, history, extractedCount, visitedUrls);

  crawlDebug("crawlAgent", "decideAction — sending to GPT", {
    model: AGENT_MODEL,
    pageUrl: pageSummary.url,
    pageTitle: pageSummary.title,
    linksCount: pageSummary.links.length,
    hasArticle: pageSummary.hasArticle,
    articlePreview: pageSummary.articlePreview?.slice(0, 200) || "(none)",
    historyLength: history.length,
    extractedCount,
  });

  crawlDebug("crawlAgent", "decideAction — full user message sent to GPT", userMessage);

  const MAX_RETRIES = 3;
  const RETRY_DELAY_MS = 2000;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await client.chat.completions.create({
        model: AGENT_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userMessage },
        ],
        ...(!isReasoningModel(AGENT_MODEL) && { temperature: 0.1 }),
        max_completion_tokens: isReasoningModel(AGENT_MODEL) ? 2048 : 300,
        response_format: { type: "json_object" },
      });

      const content = response.choices[0].message.content;
      crawlDebug("crawlAgent", "decideAction — raw GPT response", content);

      if (!content) {
        crawlError("crawlAgent", `decideAction — GPT returned empty/null content (attempt ${attempt}/${MAX_RETRIES})`, {
          finishReason: response.choices[0].finish_reason,
          model: response.model,
        });
        if (attempt < MAX_RETRIES) {
          console.log(`[agent] Empty GPT response — retrying in ${RETRY_DELAY_MS}ms (attempt ${attempt}/${MAX_RETRIES})...`);
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
          continue;
        }
        console.log(`[agent] Empty GPT response — all ${MAX_RETRIES} attempts exhausted, stopping.`);
        return { action: "done", params: { reason: "Empty GPT response after retries" }, reasoning: "Error" };
      }

      try {
        const parsed = JSON.parse(content);
        crawlLog("crawlAgent", `decideAction — parsed decision: action=${parsed.action}`, {
          action: parsed.action,
          params: parsed.params,
          reasoning: parsed.reasoning,
        });
        return parsed;
      } catch {
        crawlError("crawlAgent", "decideAction — failed to parse GPT JSON response", content);
        console.log(`[agent] Failed to parse GPT response: ${content}`);
        return { action: "done", params: { reason: "Unparseable response" }, reasoning: "Error" };
      }
    } catch (err) {
      crawlError("crawlAgent", `decideAction — GPT API call failed (attempt ${attempt}/${MAX_RETRIES})`, { message: err.message, stack: err.stack });
      if (attempt < MAX_RETRIES) {
        console.log(`[agent] GPT API error — retrying in ${RETRY_DELAY_MS}ms (attempt ${attempt}/${MAX_RETRIES})...`);
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        continue;
      }
      throw err;
    }
  }
}

/**
 * Run the full ingestion pipeline on a single extracted article.
 * Mutates the article object with enrichment fields and pushes alerts.
 *
 * @param {object} article
 * @param {object[]} articles — shared articles array (article is pushed here)
 * @param {object[]} alerts — shared alerts array
 * @param {string} stepLabel — label for log messages
 */
async function ingestArticle(article, articles, alerts, stepLabel) {
  articles.push(article);
  try {
    crawlLog("crawlAgent", `${stepLabel} running ingestion pipeline...`);
    const { ingestionResult, investigation } = await runGraphRagAlertFlow(article);
    crawlLog("crawlAgent", `${stepLabel} ingestion result`, {
      eventId: ingestionResult.eventId,
      matchedBorrowers: ingestionResult.matchedBorrowers,
      exposedBanks: ingestionResult.exposedBanks,
      impactsCount: ingestionResult.impacts?.length,
    });

    const newAlerts = await evaluateRisk(ingestionResult, article, investigation);
    crawlLog("crawlAgent", `${stepLabel} risk evaluation: ${newAlerts.length} alert(s)`, newAlerts);
    alerts.push(...newAlerts);

    const matchedEntities = ingestionResult.matchedBorrowers.map((b) => ({
      entity_id: b.borrower_id,
      name: b.borrower_name,
      confidence_score: b.confidence ?? computeEntityConfidence(article, b.borrower_name),
    }));
    const baselCategories = [
      ...new Set(ingestionResult.impacts.map((i) => toBaselIIICategory(i.category))),
    ];
    if (baselCategories.length === 0) baselCategories.push("Credit");

    Object.assign(article, {
      event_id: ingestionResult.eventId,
      matched_entities: matchedEntities,
      basel_categories: baselCategories,
      cross_referenced_banks: ingestionResult.exposedBanks.map((b) => b.bank),
    });
    crawlLog("crawlAgent", `${stepLabel} article enriched`, {
      event_id: article.event_id,
      matched_entities: matchedEntities,
      basel_categories: baselCategories,
    });
  } catch (err) {
    const functionName = "ingestArticle";
    const pageName = article?.title || "(untitled article)";
    const pageUrl = article?.url || "(no url)";
    const inputParams = {
      stepLabel,
      article: {
        title: article?.title || "",
        source: article?.source || "",
        date: article?.date || "",
        url: article?.url || "",
      },
      queryContext: err?.queryContext || null,
    };
    crawlError("crawlAgent", `${stepLabel} ingestion pipeline error`, {
      functionName,
      pageName,
      pageUrl,
      inputParams,
      message: err.message,
      stack: err.stack,
    });
    console.log(
      `[agent] Ingestion error in ${functionName} | page="${pageName}" | url=${pageUrl} | params=${JSON.stringify(inputParams)}: ${err.message}`
    );
  }
}

/**
 * Pre-crawl discovery using Tavily: find article URLs for monitored borrowers/sectors,
 * then extract and ingest each one directly without browser navigation.
 *
 * @param {object[]} borrowers
 * @param {string[]} sectors
 * @param {object[]} articles — shared articles array
 * @param {object[]} alerts — shared alerts array
 * @param {Set<string>} visitedUrls — marks discovered URLs so the browser loop skips them
 */
async function runTavilyDiscovery(borrowers, sectors, articles, alerts, visitedUrls) {
  if (!isTavilyAvailable()) return;

  crawlLog("crawlAgent", "=== Tavily pre-discovery START ===");
  console.log("[agent] Running Tavily pre-discovery...");

  const discovered = await tavilyDiscoverArticles(borrowers, sectors);
  crawlLog("crawlAgent", `Tavily discovered ${discovered.length} candidate URL(s)`);

  // Pre-filter visited URLs, then fetch all articles in parallel
  const toProcess = discovered.filter((r) => {
    if (visitedUrls.has(r.url)) return false;
    visitedUrls.add(r.url);
    return true;
  });

  const fetched = await Promise.all(
    toProcess.map(async (result) => {
      crawlLog("crawlAgent", `Tavily — extracting: ${result.url} (discoveredFor: ${result.discoveredFor})`);
      const article = await extractArticleByUrl(result.url, null) ?? buildTavilyFallbackArticle(result);
      return { article, result };
    })
  );

  // Ingest sequentially (graph writes are not parallelism-safe)
  for (const { article, result } of fetched) {
    if (!article) {
      crawlWarn("crawlAgent", `Tavily — no content extracted for: ${result.url}`);
      continue;
    }
    console.log(`[agent] Tavily discovered: ${article.title}`);
    await ingestArticle(article, articles, alerts, `[tavily:${result.discoveredFor}]`);
  }

  crawlLog("crawlAgent", `=== Tavily pre-discovery END — ${articles.length} article(s) ingested ===`);
  console.log(`[agent] Tavily discovery complete: ${articles.length} article(s) ingested`);
}

/**
 * Run an autonomous crawl session.
 *
 * @param {string[]} startUrls — URLs to begin crawling from
 * @param {object} [options]
 * @param {number} [options.maxSteps=20] — maximum actions before stopping
 * @param {number} [options.delayMs=1000] — delay between actions
 * @returns {{ articles: object[], alerts: object[], log: object[] }}
 */
export async function runCrawlSession(startUrls, options = {}) {
  const { maxSteps = 20, delayMs = 1000 } = options;

  crawlLog("crawlAgent", "=== runCrawlSession START ===", { startUrls, maxSteps, delayMs });

  crawlLog("crawlAgent", "Initializing knowledge graph...");
  await initGraph();
  crawlLog("crawlAgent", "Knowledge graph initialized");

  crawlLog("crawlAgent", "Loading instruction bundle (folder framework)...");
  const instructionBundle = loadInstructionBundle({
    contextDirs: [
      path.join(PATHS.root, "src", "ingestion"),
      PATHS.vault,
    ],
    skillNames: ["news-crawler"],
  });
  const frameworkInstructions = renderInstructionBundle(instructionBundle);
  crawlDebug("crawlAgent", "Framework instructions loaded", {
    hasIdentity: !!instructionBundle.identity,
    contextCount: instructionBundle.contexts.length,
    skillCount: instructionBundle.skills.length,
    instructionLength: frameworkInstructions.length,
  });

  const promptTemplate = loadSkillDocument("news-crawler", "SYSTEM_PROMPT.md")?.content;

  if (!promptTemplate) {
    crawlError("crawlAgent", "SYSTEM_PROMPT.md not found — cannot proceed");
    throw new Error("Missing skill prompt template: .claude/skills/news-crawler/SYSTEM_PROMPT.md");
  }
  crawlDebug("crawlAgent", "SYSTEM_PROMPT.md loaded", { templateLength: promptTemplate.length });

  // 1. Gather monitored entities from the knowledge graph (with vault fallback)
  const banks = listBanks();
  crawlLog("crawlAgent", `Vault banks found: ${banks.length}`, banks);

  const allBorrowers = [];
  const allSectors = [];

  for (const bankSlug of banks) {
    const bankName = bankSlug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

    // --- Borrowers: graph first, vault fallback ---
    crawlDebug("crawlAgent", `Querying borrowers for bank: "${bankName}" (slug: ${bankSlug})`);
    let borrowers = await getBankBorrowers(bankName);
    if (borrowers.length === 0) {
      crawlWarn("crawlAgent", `Graph returned 0 borrowers for "${bankName}" — falling back to vault`);
      const vaultDossiers = listBorrowerDossiers(bankName);
      borrowers = vaultDossiers.map((d) => ({
        borrower: d.meta.borrower_name,
        id: `borrower-${slugify(d.meta.borrower_name)}`,
        exposure: d.meta.exposure_value || 0,
        sector: d.meta.sector || "Unknown",
      }));
      crawlDebug("crawlAgent", `Vault fallback: ${borrowers.length} borrower(s) for "${bankName}"`);
    }
    for (const b of borrowers) {
      allBorrowers.push(b);
    }

    // --- Sectors: graph first, vault fallback ---
    crawlDebug("crawlAgent", `Querying sectors for bank: "${bankName}"`);
    let sectors = await getBankSectors(bankName);
    if (sectors.length === 0) {
      crawlWarn("crawlAgent", `Graph returned 0 sectors for "${bankName}" — falling back to vault`);
      const vaultSectors = listSectorSummaries(bankName);
      sectors = vaultSectors.map((s) => ({
        sector: s.meta.sector_name,
        id: `sector-${slugify(s.meta.sector_name)}`,
        exposure: s.meta.exposure_value || 0,
      }));
      crawlDebug("crawlAgent", `Vault fallback: ${sectors.length} sector(s) for "${bankName}"`);
    }
    for (const s of sectors) {
      allSectors.push(s.sector);
    }
  }

  crawlLog("crawlAgent", `Entity summary: ${allBorrowers.length} borrower(s), ${[...new Set(allSectors)].length} sector(s) across ${banks.length} bank(s)`, {
    borrowers: allBorrowers.map((b) => ({ name: b.borrower, sector: b.sector, exposure: b.exposure })),
    sectors: [...new Set(allSectors)],
  });
  console.log(
    `[agent] Monitoring ${allBorrowers.length} borrower(s), ${[...new Set(allSectors)].length} sector(s) across ${banks.length} bank(s)`
  );

  const systemPrompt = buildSystemPrompt(
    allBorrowers,
    allSectors,
    frameworkInstructions,
    promptTemplate
  );
  crawlDebug("crawlAgent", "Full system prompt built", {
    promptLength: systemPrompt.length,
    promptPreview: systemPrompt.slice(0, 500) + "...",
  });
  crawlDebug("crawlAgent", "=== FULL SYSTEM PROMPT ===", systemPrompt);

  crawlLog("crawlAgent", "Start URLs", startUrls);
  console.log(`[agent] Start URLs: ${startUrls.join(", ")}`);

  const history = [];
  const visitedUrls = new Set();
  const articles = [];
  const alerts = [];
  const log = [];
  let extractedCount = 0;

  // 2. Tavily pre-discovery (runs before browser, no Playwright needed)
  await runTavilyDiscovery(allBorrowers, [...new Set(allSectors)], articles, alerts, visitedUrls);
  extractedCount = articles.length;

  // 3. Initialize browser
  crawlLog("crawlAgent", "Launching headless browser...");
  await initBrowser();
  const page = await newPage();
  crawlLog("crawlAgent", "Browser launched and page created");

  // 3. Navigate to first start URL
  const startUrl = startUrls[0] || "https://theedgemarkets.com";
  crawlLog("crawlAgent", `Navigating to start URL: ${startUrl}`);
  console.log(`[agent] Starting crawl at: ${startUrl}`);
  const startNavigationOk = await navigateTo(page, startUrl);
  if (!startNavigationOk) {
    crawlError("crawlAgent", `Initial navigation FAILED for ${startUrl} — aborting session`);
    await closeBrowser();
    return {
      articles,
      alerts,
      log: [{ step: 0, url: startUrl, action: "navigate_to", params: { url: startUrl }, reasoning: "Initial navigation failed" }],
    };
  }
  crawlLog("crawlAgent", `Initial navigation succeeded — now on: ${startUrl}`);

  // 4. Agent loop
  for (let step = 0; step < maxSteps; step++) {
    crawlLog("crawlAgent", `--- Step ${step}/${maxSteps} ---`);

    const pageSummary = await getPageSummary(page);
    crawlDebug("crawlAgent", `Step ${step} page summary`, {
      url: pageSummary.url,
      title: pageSummary.title,
      linksCount: pageSummary.links.length,
      hasArticle: pageSummary.hasArticle,
      articlePreview: pageSummary.articlePreview?.slice(0, 200) || "(none)",
      linkSample: pageSummary.links.slice(0, 5).map((l) => `"${l.text}" → ${l.href}`),
    });

    // Track current page URL as visited
    visitedUrls.add(pageSummary.url);

    // Ask GPT for next action
    const decision = await decideAction(systemPrompt, pageSummary, history, extractedCount, visitedUrls);

    const logEntry = {
      step,
      url: pageSummary.url,
      action: decision.action,
      params: decision.params,
      reasoning: decision.reasoning,
    };
    log.push(logEntry);
    crawlLog("crawlAgent", `Step ${step} decision`, logEntry);

    console.log(
      `[agent] Step ${step}: ${decision.action} — ${decision.reasoning || ""}`
    );

    history.push({ url: pageSummary.url, action: decision.action });

    // Execute action
    switch (decision.action) {
      case "navigate_to": {
        const targetUrl = decision.params?.url;
        if (!targetUrl) {
          crawlWarn("crawlAgent", `Step ${step} navigate_to missing url param`, decision.params);
          console.log("[agent] navigate_to missing url param");
        } else if (visitedUrls.has(targetUrl)) {
          crawlWarn("crawlAgent", `Step ${step} SKIPPING duplicate navigate_to: ${targetUrl}`);
          console.log(`[agent] Skipping already-visited URL: ${targetUrl}`);
        } else {
          crawlLog("crawlAgent", `Step ${step} executing navigate_to: ${targetUrl}`);
          const navOk = await navigateTo(page, targetUrl);
          crawlLog("crawlAgent", `Step ${step} navigate_to result: ${navOk ? "SUCCESS" : "FAILED"}`);
        }
        break;
      }

      case "click_link": {
        const linkText = decision.params?.linkText;
        if (linkText) {
          crawlLog("crawlAgent", `Step ${step} executing click_link: "${linkText}"`);
          const clicked = await clickLink(page, linkText);
          crawlLog("crawlAgent", `Step ${step} click_link result: ${clicked ? "SUCCESS" : "FAILED"}`);
          if (clicked) {
            visitedUrls.add(clicked);
          } else {
            crawlWarn("crawlAgent", `Step ${step} could not find/click link: "${linkText}"`);
            console.log(`[agent] Could not click link: "${linkText}"`);
          }
        }
        break;
      }

      case "extract_article": {
        crawlLog("crawlAgent", `Step ${step} executing extract_article on: ${pageSummary.url}`);
        // Try Firecrawl first (Tier 2), fall back to Playwright DOM (Tier 3)
        const article = await extractArticleByUrl(pageSummary.url, page);
        if (article) {
          crawlLog("crawlAgent", `Step ${step} article extracted via ${article.extractedVia}`, {
            title: article.title,
            source: article.source,
            date: article.date,
            url: article.url,
            bodyLength: article.body?.length,
          });
          console.log(`[agent] Extracted (${article.extractedVia}): "${article.title}"`);
          extractedCount++;
          await ingestArticle(article, articles, alerts, `[step:${step}]`);
        } else {
          crawlWarn("crawlAgent", `Step ${step} no article content extracted from page: ${pageSummary.url}`);
          console.log("[agent] No article content extracted from page.");
        }
        // Go back after extracting (only needed for Playwright path; harmless otherwise)
        await page.goBack().catch(() => {});
        await page.waitForTimeout(1000);
        break;
      }

      case "search": {
        const queryText = decision.params?.query;
        if (queryText) {
          crawlLog("crawlAgent", `Step ${step} executing search: "${queryText}"`);
          const searchOk = await search(page, queryText);
          crawlLog("crawlAgent", `Step ${step} search result: ${searchOk ? "SUCCESS" : "FAILED"}`);
        }
        break;
      }

      case "tavily_search": {
        const queryText = decision.params?.query;
        if (queryText) {
          crawlLog("crawlAgent", `Step ${step} executing tavily_search: "${queryText}"`);
          console.log(`[agent] Tavily search: "${queryText}"`);
          const results = await tavilySearch(queryText, { limit: 5, includeContent: true });

          // Pre-filter visited, then fetch in parallel
          const toProcess = results.filter((r) => {
            if (visitedUrls.has(r.url)) return false;
            visitedUrls.add(r.url);
            return true;
          });

          const fetched = await Promise.all(
            toProcess.map(async (r) => {
              crawlLog("crawlAgent", `Step ${step} tavily_search — extracting: ${r.url}`);
              const article = await extractArticleByUrl(r.url, null) ?? buildTavilyFallbackArticle(r);
              return { article, r };
            })
          );

          for (const { article } of fetched) {
            if (!article) continue;
            console.log(`[agent] Tavily extracted: "${article.title}"`);
            extractedCount++;
            await ingestArticle(article, articles, alerts, `[step:${step}:tavily]`);
          }
        }
        break;
      }

      case "done": {
        crawlLog("crawlAgent", `Step ${step} agent decided DONE`, { reason: decision.params?.reason });
        console.log(`[agent] Done: ${decision.params?.reason || "No reason given"}`);
        step = maxSteps; // Exit loop
        break;
      }

      default:
        crawlWarn("crawlAgent", `Step ${step} unknown action: ${decision.action}`, decision);
        console.log(`[agent] Unknown action: ${decision.action}`);
    }

    // Rate limiting
    if (decision.action !== "done") {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  await closeBrowser();

  crawlLog("crawlAgent", "=== runCrawlSession END ===", {
    totalSteps: history.length,
    articlesExtracted: articles.length,
    alertsGenerated: alerts.length,
  });
  console.log(
    `\n[agent] Session complete: ${history.length} steps, ${articles.length} articles extracted, ${alerts.length} alerts generated.`
  );

  return { articles, alerts, log };
}
