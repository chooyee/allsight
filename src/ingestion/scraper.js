import { chromium } from "playwright";
import { detectSource } from "./scraperConfig.js";
import { crawlLog, crawlDebug, crawlWarn, crawlError } from "../utils/crawlLogger.js";
import { firecrawlScrape, isFirecrawlAvailable } from "./firecrawlClient.js";

let browser = null;

/** Launch headless Chromium. Reuses a single browser instance. */
export async function initBrowser() {
  if (browser) {
    crawlDebug("scraper", "Browser already initialized — reusing");
    return browser;
  }
  crawlLog("scraper", "Launching headless Chromium...");
  try {
    browser = await chromium.launch({ headless: true });
    crawlLog("scraper", "Chromium launched successfully");
  } catch (err) {
    crawlError("scraper", "Failed to launch Chromium", { message: err.message, stack: err.stack });
    throw err;
  }
  return browser;
}

/** Close the browser instance. */
export async function closeBrowser() {
  if (browser) {
    crawlLog("scraper", "Closing browser");
    await browser.close();
    browser = null;
  }
}

/** Create a new browser page with standard settings. */
export async function newPage() {
  const b = await initBrowser();
  const page = await b.newPage();
  page.setDefaultTimeout(15000);
  crawlLog("scraper", "New browser page created (timeout=15s)");
  return page;
}

/**
 * Navigate to a URL and wait for the page to settle.
 * Returns true on success, false on failure.
 */
export async function navigateTo(page, url) {
  crawlLog("scraper", `navigateTo: ${url}`);
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
    // Brief wait for dynamic content
    await page.waitForTimeout(1500);
    const finalUrl = page.url();
    crawlLog("scraper", `navigateTo SUCCESS — final URL: ${finalUrl}`);
    return true;
  } catch (err) {
    crawlError("scraper", `navigateTo FAILED: ${url}`, { message: err.message });
    console.log(`[scraper] Navigation failed: ${url} — ${err.message}`);
    return false;
  }
}

/**
 * Extract a structured page summary for the AI agent.
 * Returns a compact representation of the current page state.
 *
 * @param {import('playwright').Page} page
 * @param {number} maxLinks — max links to include (keeps token usage low)
 * @returns {{ url: string, title: string, links: Array<{text: string, href: string}>, hasArticle: boolean, articlePreview: string }}
 */
export async function getPageSummary(page, maxLinks = 30) {
  const currentUrl = page.url();
  crawlDebug("scraper", `getPageSummary for: ${currentUrl}`);
  try {
    const url = page.url();
    const title = await page.title().catch(() => "Unavailable");

    const links = await page.evaluate((max) => {
      const anchors = Array.from(document.querySelectorAll("a[href]"));
      const seen = new Set();
      const result = [];

      for (const a of anchors) {
        const text = a.textContent.trim().replace(/\s+/g, " ");
        const href = a.href;
        if (
          !text ||
          text.length < 5 ||
          text.length > 200 ||
          href.startsWith("javascript:") ||
          href === "#" ||
          seen.has(href) ||
          // Filter out ad/sponsored "Continue Reading" links (e.g. theedgemalaysia.com/node/...)
          (/\/node\/\d+/.test(href) && /continue\s+reading/i.test(text))
        ) {
          continue;
        }
        seen.add(href);
        result.push({ text: text.slice(0, 120), href });
        if (result.length >= max) break;
      }
      return result;
    }, maxLinks).catch(() => []);

    const hasArticle = await page.evaluate(() => {
      const indicators = [
        "article",
        "[class*='article-body']",
        "[class*='story-body']",
        "[class*='post-content']",
        "[class*='entry-content']",
      ];
      return indicators.some((sel) => document.querySelector(sel) !== null);
    }).catch(() => false);

    const articlePreview = await page.evaluate(() => {
      const candidates = document.querySelectorAll(
        "article p, main p, [class*='article'] p, [class*='story'] p, [class*='content'] p"
      );
      const texts = Array.from(candidates)
        .map((p) => p.textContent.trim())
        .filter((t) => t.length > 30);
      return texts.slice(0, 3).join(" ").slice(0, 500);
    }).catch(() => "");

    crawlDebug("scraper", `getPageSummary result`, {
      url,
      title,
      linksFound: links.length,
      hasArticle,
      articlePreviewLength: articlePreview.length,
    });

    return { url, title, links, hasArticle, articlePreview };
  } catch (err) {
    crawlError("scraper", `getPageSummary failed for: ${currentUrl}`, { message: err.message });
    console.log(`[scraper] Failed to summarize page: ${err.message}`);
    return {
      url: page.url(),
      title: "Unavailable",
      links: [],
      hasArticle: false,
      articlePreview: "",
    };
  }
}

/**
 * Extract full article content from the current page.
 * Uses source-specific CSS selectors via scraperConfig.
 *
 * @param {import('playwright').Page} page
 * @returns {{ title: string, body: string, source: string, date: string, url: string } | null}
 */
export async function extractArticle(page) {
  const url = page.url();
  const config = detectSource(url);

  crawlLog("scraper", `extractArticle at: ${url}`, {
    detectedSource: config.name,
    selectors: config.selectors,
  });

  try {
    const data = await page.evaluate((sel) => {
      // Title
      const titleEl = document.querySelector(sel.title);
      const title = titleEl ? titleEl.textContent.trim() : document.title;

      // Body — concatenate all matching paragraph elements
      const bodyEls = document.querySelectorAll(sel.body);
      const body = Array.from(bodyEls)
        .map((el) => el.textContent.trim())
        .filter((t) => t.length > 20)
        .join("\n\n");

      // Date
      let date = null;
      const dateEl = document.querySelector(sel.date);
      if (dateEl) {
        date = dateEl.getAttribute("datetime") ||
               dateEl.getAttribute("content") ||
               dateEl.textContent.trim();
      }
      // Fallback: meta tag
      if (!date) {
        const metaDate = document.querySelector(
          'meta[property="article:published_time"]'
        );
        if (metaDate) date = metaDate.getAttribute("content");
      }

      return {
        title,
        body,
        date,
        bodyElCount: bodyEls.length,
        titleFound: !!titleEl,
        dateFound: !!dateEl,
      };
    }, config.selectors);

    crawlDebug("scraper", `extractArticle raw result`, {
      title: data.title,
      bodyLength: data.body?.length,
      bodyElCount: data.bodyElCount,
      titleFound: data.titleFound,
      dateFound: data.dateFound,
      date: data.date,
    });

    if (!data.body || data.body.length < 50) {
      crawlWarn("scraper", `Article body too short (${data.body?.length || 0} chars) at ${url} — skipping`, {
        title: data.title,
        bodyPreview: data.body?.slice(0, 100),
        selectors: config.selectors,
      });
      console.log(`[scraper] Article body too short at ${url}, skipping.`);
      return null;
    }

    // Derive source name from domain
    const hostname = new URL(url).hostname;
    const source = config.name !== "default" ? config.name : hostname;

    // Normalize date
    const parsedDate = data.date ? new Date(data.date) : null;
    const date = parsedDate && !isNaN(parsedDate)
      ? parsedDate.toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    const result = {
      title: data.title,
      body: data.body,
      source,
      date,
      url,
    };

    crawlLog("scraper", `extractArticle SUCCESS`, {
      title: result.title,
      source: result.source,
      date: result.date,
      bodyLength: result.body.length,
    });

    return result;
  } catch (err) {
    crawlError("scraper", `extractArticle FAILED at ${url}`, { message: err.message, stack: err.stack });
    console.log(`[scraper] Extraction failed at ${url}: ${err.message}`);
    return null;
  }
}

/**
 * Extract an article from a URL using a tiered approach:
 *   Tier 2 — Firecrawl API (clean markdown, no browser needed)
 *   Tier 3 — Playwright DOM extraction (fallback)
 *
 * Pass an active Playwright `page` to enable the Tier 3 fallback.
 *
 * @param {string} url
 * @param {import('playwright').Page|null} [page]
 * @returns {{ title: string, body: string, source: string, date: string, url: string, extractedVia: string } | null}
 */
export async function extractArticleByUrl(url, page = null) {
  // Tier 2: Firecrawl
  if (isFirecrawlAvailable()) {
    crawlLog("scraper", `extractArticleByUrl — trying Firecrawl for: ${url}`);
    const result = await firecrawlScrape(url);
    if (result) {
      const hostname = new URL(url).hostname;
      const parsedDate = result.date ? new Date(result.date) : null;
      const date = parsedDate && !isNaN(parsedDate)
        ? parsedDate.toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10);
      crawlLog("scraper", `extractArticleByUrl — Firecrawl SUCCESS for: ${url}`);
      return {
        title: result.title || url,
        body: result.markdown,
        source: hostname,
        date,
        url,
        extractedVia: "firecrawl",
      };
    }
    crawlWarn("scraper", `extractArticleByUrl — Firecrawl returned nothing, falling back to Playwright for: ${url}`);
  }

  // Tier 3: Playwright DOM fallback
  if (!page) {
    crawlWarn("scraper", `extractArticleByUrl — no Playwright page provided, cannot fall back for: ${url}`);
    return null;
  }
  const navOk = await navigateTo(page, url);
  if (!navOk) return null;
  const article = await extractArticle(page);
  if (article) article.extractedVia = "playwright";
  return article;
}

/**
 * Click a link on the page by matching its visible text.
 * Returns true if navigation occurred, false otherwise.
 */
export async function clickLink(page, linkText) {
  crawlLog("scraper", `clickLink: looking for link with text "${linkText}"`);
  try {
    // Find the link by text content (partial match, case-insensitive)
    const link = await page.locator("a", { hasText: linkText }).first();
    if (!(await link.isVisible())) {
      crawlWarn("scraper", `clickLink: link not visible for text "${linkText}"`);
      console.log(`[scraper] Link not visible: "${linkText}"`);
      return false;
    }

    const startUrl = page.url();
    const href = await link.getAttribute("href").catch(() => null);
    const resolvedHref = href ? new URL(href, startUrl).href : null;
    crawlDebug("scraper", `clickLink: found visible link, href=${href || "(unknown)"}`);

    await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {}),
      link.click(),
    ]);
    await page.waitForTimeout(1000);

    let finalUrl = page.url();
    if (resolvedHref && finalUrl === startUrl && resolvedHref !== startUrl) {
      crawlWarn("scraper", `clickLink: click did not navigate, falling back to direct navigation: ${resolvedHref}`);
      const navOk = await navigateTo(page, resolvedHref);
      if (!navOk) {
        crawlWarn("scraper", `clickLink: fallback navigation failed for "${linkText}"`);
        return false;
      }
      finalUrl = page.url();
    }

    if (finalUrl === startUrl) {
      crawlWarn("scraper", `clickLink: page URL unchanged after clicking "${linkText}"`, {
        startUrl,
        resolvedHref,
      });
      return false;
    }

    crawlLog("scraper", `clickLink SUCCESS — now on: ${finalUrl}`);
    return finalUrl;
  } catch (err) {
    crawlError("scraper", `clickLink FAILED for "${linkText}"`, { message: err.message });
    console.log(`[scraper] Click failed for "${linkText}": ${err.message}`);
    return false;
  }
}

/**
 * Type a search query into a search input and submit.
 * Tries common search input selectors.
 */
export async function search(page, queryText) {
  crawlLog("scraper", `search: typing "${queryText}" into search box`);
  try {
    const searchInput = await page
      .locator('input[type="search"], input[name="q"], input[name="query"], input[placeholder*="search" i]')
      .first();

    if (!(await searchInput.isVisible())) {
      crawlWarn("scraper", `search: no visible search input found on page ${page.url()}`);
      console.log("[scraper] No search input found on page.");
      return false;
    }

    await searchInput.fill(queryText);
    await searchInput.press("Enter");
    await page.waitForTimeout(2000);
    crawlLog("scraper", `search SUCCESS — query "${queryText}" submitted, now on: ${page.url()}`);
    return true;
  } catch (err) {
    crawlError("scraper", `search FAILED for "${queryText}"`, { message: err.message });
    console.log(`[scraper] Search failed: ${err.message}`);
    return false;
  }
}
