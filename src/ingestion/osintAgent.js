import OpenAI from "openai";
import path from "path";
import fs from "fs";
import {
  loadInstructionBundle,
  loadSkillDocument,
  renderInstructionBundle,
} from "../agents/folderFramework.js";
import { PATHS, LLM, isReasoningModel } from "../utils/config.js";
import { crawlLog, crawlDebug, crawlWarn, crawlError } from "../utils/crawlLogger.js";
import { initGraph } from "../graph/graphClient.js";
import { storeOsintIntel } from "../graph/osintGraphWriter.js";
import {
  initBrowser,
  closeBrowser,
  newPage,
  navigateTo,
  getPageSummary,
  extractArticle,
  clickLink,
  search,
} from "./scraper.js";

const AGENT_MODEL = LLM.model;

let openai = null;

function getOpenAI() {
  if (openai) return openai;
  openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return openai;
}

/**
 * Build the system prompt for the OSINT crawl agent.
 */
function buildSystemPrompt(targetBank, frameworkInstructions, promptTemplate) {
  const renderedPrompt = promptTemplate.replace("{{TARGET_BANK}}", targetBank);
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
 */
async function decideAction(systemPrompt, pageSummary, history, extractedCount, visitedUrls) {
  const client = getOpenAI();
  const userMessage = formatPageContext(pageSummary, history, extractedCount, visitedUrls);

  crawlDebug("osintAgent", "decideAction — sending to GPT", {
    model: AGENT_MODEL,
    pageUrl: pageSummary.url,
    linksCount: pageSummary.links.length,
  });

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
      if (!content) {
        if (attempt < MAX_RETRIES) {
          console.log(`[agent] Empty GPT response — retrying in ${RETRY_DELAY_MS}ms (attempt ${attempt}/${MAX_RETRIES})...`);
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
          continue;
        }
        return { action: "done", params: { reason: "Empty GPT response after retries" }, reasoning: "Error" };
      }

      try {
        return JSON.parse(content);
      } catch {
        crawlError("osintAgent", "Failed to parse GPT JSON response", content);
        return { action: "done", params: { reason: "Unparseable response" }, reasoning: "Error" };
      }
    } catch (err) {
      if (attempt < MAX_RETRIES) {
        console.log(`[agent] GPT API error — retrying in ${RETRY_DELAY_MS}ms (attempt ${attempt}/${MAX_RETRIES})...`);
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        continue;
      }
      crawlError("osintAgent", "GPT API call failed", { message: err.message });
      throw err;
    }
  }
}

/**
 * Use LLM to extract structured OSINT intelligence from an article.
 *
 * @param {{ title: string, body: string, source: string, url: string }} article
 * @param {string} targetBank
 * @returns {{ personnel: object[], partners: object[], subsidiaries: object[], events: object[], confidence: number }}
 */
async function extractOsintIntel(article, targetBank) {
  const client = getOpenAI();

  const prompt = `Analyze the following news article about "${targetBank}" and extract structured intelligence.

Return a JSON object with these fields:
- "personnel": array of { "name": string, "role": string, "context": string } for any mentioned executives, board members, key hires, departures
- "partners": array of { "name": string, "relationship": string, "context": string } for business partners, JV partners, clients, suppliers, counterparties
- "subsidiaries": array of { "name": string, "type": string, "context": string } where type is one of: subsidiary, acquisition, divestiture, merger
- "events": array of { "type": string, "summary": string } for organizational changes, regulatory actions, strategy announcements
- "confidence": number 0-1 indicating how relevant this article is to ${targetBank}

If a category has no matches, return an empty array. Only include entities that are clearly mentioned in the article.

Article title: ${article.title}
Source: ${article.source}
URL: ${article.url}

Article body:
${article.body?.slice(0, 4000) || ""}`;

  try {
    const response = await client.chat.completions.create({
      model: AGENT_MODEL,
      messages: [{ role: "user", content: prompt }],
      ...(!isReasoningModel(AGENT_MODEL) && { temperature: 0.1 }),
      max_completion_tokens: isReasoningModel(AGENT_MODEL) ? 4096 : 1500,
      response_format: { type: "json_object" },
    });

    const content = response.choices[0].message.content;
    if (!content) {
      return { personnel: [], partners: [], subsidiaries: [], events: [], confidence: 0 };
    }

    try {
      const parsed = JSON.parse(content);
      return {
        personnel: Array.isArray(parsed.personnel) ? parsed.personnel : [],
        partners: Array.isArray(parsed.partners) ? parsed.partners : [],
        subsidiaries: Array.isArray(parsed.subsidiaries) ? parsed.subsidiaries : [],
        events: Array.isArray(parsed.events) ? parsed.events : [],
        confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0.5,
      };
    } catch {
      crawlError("osintAgent", "Failed to parse OSINT extraction response", content);
      return { personnel: [], partners: [], subsidiaries: [], events: [], confidence: 0 };
    }
  } catch (err) {
    crawlError("osintAgent", "OSINT extraction API call failed", { message: err.message });
    return { personnel: [], partners: [], subsidiaries: [], events: [], confidence: 0 };
  }
}

/**
 * Merge extracted intel into the cumulative intel object, deduplicating by name.
 */
function mergeIntel(cumulative, extracted) {
  for (const key of ["personnel", "partners", "subsidiaries"]) {
    const seen = new Set(cumulative[key].map((e) => e.name?.toLowerCase()));
    for (const item of extracted[key]) {
      const lower = item.name?.toLowerCase();
      if (lower && !seen.has(lower)) {
        seen.add(lower);
        cumulative[key].push(item);
      }
    }
  }
  cumulative.events.push(...extracted.events);
}

/**
 * Run an autonomous OSINT crawl session for a target bank.
 *
 * @param {string} targetBank — Name of the bank to investigate
 * @param {string[]} startUrls — URLs to begin crawling from
 * @param {object} [options]
 * @param {number} [options.maxSteps=20]
 * @param {number} [options.delayMs=1000]
 * @returns {{ articles: object[], intel: object, log: object[] }}
 */
export async function runOsintSession(targetBank, startUrls, options = {}) {
  const { maxSteps = 20, delayMs = 1000 } = options;

  crawlLog("osintAgent", "=== runOsintSession START ===", { targetBank, startUrls, maxSteps, delayMs });

  // Load skill prompt
  // Initialize graph DB for OSINT storage
  await initGraph();

  crawlLog("osintAgent", "Loading instruction bundle...");
  const instructionBundle = loadInstructionBundle({
    contextDirs: [path.join(PATHS.root, "src", "ingestion")],
    skillNames: ["bank-osint"],
  });
  const frameworkInstructions = renderInstructionBundle(instructionBundle);

  const promptTemplate = loadSkillDocument("bank-osint", "SYSTEM_PROMPT.md")?.content;
  if (!promptTemplate) {
    throw new Error("Missing skill prompt template: .claude/skills/bank-osint/SYSTEM_PROMPT.md");
  }

  const systemPrompt = buildSystemPrompt(targetBank, frameworkInstructions, promptTemplate);
  crawlDebug("osintAgent", "System prompt built", { promptLength: systemPrompt.length });

  console.log(`[osint] Target bank: ${targetBank}`);
  console.log(`[osint] Start URLs: ${startUrls.join(", ")}`);

  // Initialize browser
  await initBrowser();
  const page = await newPage();

  const history = [];
  const visitedUrls = new Set();
  const articles = [];
  const intel = { personnel: [], partners: [], subsidiaries: [], events: [] };
  const log = [];
  let extractedCount = 0;

  // Navigate to first start URL
  const startUrl = startUrls[0] || "https://theedgemarkets.com";
  console.log(`[osint] Starting crawl at: ${startUrl}`);
  const startOk = await navigateTo(page, startUrl);
  if (!startOk) {
    crawlError("osintAgent", `Initial navigation FAILED for ${startUrl}`);
    await closeBrowser();
    return { articles, intel, log: [{ step: 0, url: startUrl, action: "navigate_to", reasoning: "Initial navigation failed" }] };
  }

  // Agent loop
  for (let step = 0; step < maxSteps; step++) {
    crawlLog("osintAgent", `--- Step ${step}/${maxSteps} ---`);

    const pageSummary = await getPageSummary(page);

    // Track current page URL as visited
    visitedUrls.add(pageSummary.url);

    const decision = await decideAction(systemPrompt, pageSummary, history, extractedCount, visitedUrls);

    const logEntry = {
      step,
      url: pageSummary.url,
      action: decision.action,
      params: decision.params,
      reasoning: decision.reasoning,
    };
    log.push(logEntry);
    console.log(`[osint] Step ${step}: ${decision.action} — ${decision.reasoning || ""}`);

    history.push({ url: pageSummary.url, action: decision.action });

    switch (decision.action) {
      case "navigate_to": {
        const targetUrl = decision.params?.url;
        if (!targetUrl) {
          console.log("[osint] navigate_to missing url param");
        } else if (visitedUrls.has(targetUrl)) {
          crawlWarn("osintAgent", `Step ${step} SKIPPING duplicate navigate_to: ${targetUrl}`);
          console.log(`[osint] Skipping already-visited URL: ${targetUrl}`);
        } else {
          await navigateTo(page, targetUrl);
        }
        break;
      }

      case "click_link": {
        const linkText = decision.params?.linkText;
        if (linkText) {
          const clicked = await clickLink(page, linkText);
          if (clicked) {
            visitedUrls.add(clicked);
          } else {
            console.log(`[osint] Could not click link: "${linkText}"`);
          }
        }
        break;
      }

      case "extract_article": {
        const article = await extractArticle(page);
        if (article) {
          console.log(`[osint] Extracted: "${article.title}"`);
          articles.push(article);
          extractedCount++;

          // Run OSINT intelligence extraction
          try {
            const extracted = await extractOsintIntel(article, targetBank);
            crawlLog("osintAgent", `Step ${step} OSINT extraction`, {
              personnel: extracted.personnel.length,
              partners: extracted.partners.length,
              subsidiaries: extracted.subsidiaries.length,
              events: extracted.events.length,
              confidence: extracted.confidence,
            });

            article.osint = extracted;
            mergeIntel(intel, extracted);

            // Store in KuzuDB
            try {
              await storeOsintIntel(targetBank, extracted, article.url);
            } catch (storeErr) {
              crawlError("osintAgent", `Step ${step} Kuzu storage error`, { message: storeErr.message });
            }
          } catch (err) {
            crawlError("osintAgent", `Step ${step} OSINT extraction error`, { message: err.message });
          }
        } else {
          console.log("[osint] No article content extracted from page.");
        }
        await page.goBack().catch(() => {});
        await page.waitForTimeout(1000);
        break;
      }

      case "search": {
        const queryText = decision.params?.query;
        if (queryText) {
          await search(page, queryText);
        }
        break;
      }

      case "done": {
        console.log(`[osint] Done: ${decision.params?.reason || "No reason given"}`);
        step = maxSteps;
        break;
      }

      default:
        console.log(`[osint] Unknown action: ${decision.action}`);
    }

    if (decision.action !== "done") {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  await closeBrowser();

  // Save OSINT results
  const logDir = path.join(PATHS.root, ".data", "osint-logs");
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = path.join(
    logDir,
    `osint-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`
  );
  fs.writeFileSync(
    logFile,
    JSON.stringify({ targetBank, startUrls, intel, articles: articles.length, log }, null, 2)
  );

  crawlLog("osintAgent", "=== runOsintSession END ===", {
    totalSteps: history.length,
    articlesExtracted: articles.length,
    personnelFound: intel.personnel.length,
    partnersFound: intel.partners.length,
    subsidiariesFound: intel.subsidiaries.length,
    eventsFound: intel.events.length,
  });

  console.log(
    `\n[osint] Session complete: ${history.length} steps, ${articles.length} articles, ` +
    `${intel.personnel.length} personnel, ${intel.partners.length} partners, ` +
    `${intel.subsidiaries.length} subsidiaries, ${intel.events.length} events.`
  );

  return { articles, intel, log };
}
