import axios from "axios";
import { crawlLog, crawlWarn, crawlError } from "../utils/crawlLogger.js";
import { FINANCIAL_DOMAINS } from "./scraperConfig.js";

const TAVILY_API = "https://api.tavily.com";

function getApiKey() {
  return process.env.TAVILY_API_KEY || null;
}

export function isTavilyAvailable() {
  return !!getApiKey();
}

/**
 * Search for articles via Tavily's LLM-optimized search API.
 *
 * @param {string} query
 * @param {{ limit?: number, deep?: boolean, domains?: string[], includeContent?: boolean }} [options]
 * @returns {Array<{ url: string, title: string, content: string, raw_content: string, score: number }>}
 */
export async function tavilySearch(query, options = {}) {
  const key = getApiKey();
  if (!key) return [];

  try {
    crawlLog("tavily", `Search: "${query}"`);
    const payload = {
      api_key: key,
      query,
      search_depth: options.deep ? "advanced" : "basic",
      include_raw_content: options.includeContent ?? true,
      max_results: options.limit || 5,
    };

    if (options.domains?.length) {
      payload.include_domains = options.domains;
    }

    const res = await axios.post(`${TAVILY_API}/search`, payload, { timeout: 30000 });
    const results = res.data?.results || [];
    crawlLog("tavily", `Search returned ${results.length} result(s) for: "${query}"`);
    return results.map((r) => ({
      url: r.url,
      title: r.title || "",
      content: r.content || "",
      raw_content: r.raw_content || "",
      score: r.score || 0,
    }));
  } catch (err) {
    crawlError("tavily", `Search FAILED: "${query}"`, { message: err.message });
    return [];
  }
}

/**
 * Build a minimal article object from a Tavily search result as a last-resort fallback
 * when Firecrawl and Playwright extraction both fail.
 * Returns null if there is insufficient content.
 *
 * @param {{ url: string, title: string, raw_content?: string, content?: string }} result
 * @returns {{ title: string, body: string, source: string, date: string, url: string, extractedVia: string } | null}
 */
export function buildTavilyFallbackArticle(result) {
  const body = result.raw_content || result.content || "";
  if (body.length < 50) return null;
  return {
    title: result.title || result.url,
    body,
    source: new URL(result.url).hostname,
    date: new Date().toISOString().slice(0, 10),
    url: result.url,
    extractedVia: "tavily",
  };
}

/**
 * Run pre-crawl discovery: search Tavily for articles about monitored borrowers and sectors.
 * Borrower and sector searches run in parallel. Returns deduplicated candidates sorted by score.
 *
 * @param {Array<{ borrower: string, sector: string, exposure: number }>} borrowers
 * @param {string[]} sectors
 * @param {{ maxBorrowers?: number, maxSectors?: number, limit?: number }} [options]
 * @returns {Array<{ url: string, title: string, content: string, raw_content: string, score: number, discoveredFor: string }>}
 */
export async function tavilyDiscoverArticles(borrowers, sectors, options = {}) {
  if (!isTavilyAvailable()) {
    crawlWarn("tavily", "TAVILY_API_KEY not set — skipping pre-discovery");
    return [];
  }

  const topBorrowers = [...borrowers]
    .sort((a, b) => (b.exposure || 0) - (a.exposure || 0))
    .slice(0, options.maxBorrowers || 3);
  const topSectors = [...new Set(sectors)].slice(0, options.maxSectors || 2);

  // Run all borrower + sector searches in parallel
  const borrowerSearches = topBorrowers.map(async (b) => {
    const results = await tavilySearch(`${b.borrower} Malaysia financial news`, {
      limit: options.limit || 5,
      domains: FINANCIAL_DOMAINS,
      includeContent: true,
    });
    return results.map((r) => ({ ...r, discoveredFor: b.borrower }));
  });

  const sectorSearches = topSectors.map(async (sector) => {
    const results = await tavilySearch(`Malaysia ${sector} sector banking credit risk`, {
      limit: 3,
      domains: FINANCIAL_DOMAINS,
      includeContent: true,
    });
    return results.map((r) => ({ ...r, discoveredFor: sector }));
  });

  const batches = await Promise.all([...borrowerSearches, ...sectorSearches]);

  // Deduplicate across all batches
  const seen = new Set();
  const allResults = [];
  for (const batch of batches) {
    for (const r of batch) {
      if (!seen.has(r.url)) {
        seen.add(r.url);
        allResults.push(r);
      }
    }
  }

  crawlLog("tavily", `Discovery complete: ${allResults.length} unique article URL(s) found`);
  return allResults.sort((a, b) => b.score - a.score);
}
