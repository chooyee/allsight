import axios from "axios";
import { crawlLog, crawlWarn, crawlError } from "../utils/crawlLogger.js";

const FIRECRAWL_API = "https://api.firecrawl.dev/v1";

function getApiKey() {
  return process.env.FIRECRAWL_API_KEY || null;
}

export function isFirecrawlAvailable() {
  return !!getApiKey();
}

/**
 * Scrape a URL via Firecrawl and return clean markdown content.
 * Returns null if unavailable or extraction fails.
 *
 * @param {string} url
 * @returns {{ markdown: string, title: string, date: string|null, url: string } | null}
 */
export async function firecrawlScrape(url) {
  const key = getApiKey();
  if (!key) return null;

  try {
    crawlLog("firecrawl", `Scraping: ${url}`);
    const res = await axios.post(
      `${FIRECRAWL_API}/scrape`,
      { url, formats: ["markdown"] },
      {
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        timeout: 30000,
      }
    );
    const data = res.data?.data;
    if (!data?.markdown || data.markdown.length < 100) {
      crawlWarn("firecrawl", `Scrape returned too little content for: ${url}`);
      return null;
    }
    crawlLog("firecrawl", `Scrape SUCCESS: ${url} (${data.markdown.length} chars)`);
    return {
      markdown: data.markdown,
      title: data.metadata?.title || data.metadata?.ogTitle || "",
      date: data.metadata?.publishedTime || data.metadata?.ogPublishedTime || null,
      url: data.metadata?.sourceURL || url,
    };
  } catch (err) {
    crawlError("firecrawl", `Scrape FAILED: ${url}`, { message: err.message });
    return null;
  }
}

/**
 * Search via Firecrawl and return results with scraped markdown content.
 *
 * @param {string} query
 * @param {{ limit?: number }} [options]
 * @returns {Array<{ url: string, title: string, markdown: string, date: string|null }>}
 */
export async function firecrawlSearch(query, options = {}) {
  const key = getApiKey();
  if (!key) return [];

  try {
    crawlLog("firecrawl", `Search: "${query}"`);
    const res = await axios.post(
      `${FIRECRAWL_API}/search`,
      {
        query,
        limit: options.limit || 5,
        scrapeOptions: { formats: ["markdown"] },
      },
      {
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        timeout: 30000,
      }
    );
    const results = res.data?.data || [];
    crawlLog("firecrawl", `Search returned ${results.length} result(s) for: "${query}"`);
    return results.map((r) => ({
      url: r.url,
      title: r.metadata?.title || "",
      markdown: r.markdown || "",
      date: r.metadata?.publishedTime || null,
    }));
  } catch (err) {
    crawlError("firecrawl", `Search FAILED: "${query}"`, { message: err.message });
    return [];
  }
}
