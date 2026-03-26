/**
 * Source-specific CSS selector configurations for news scraping.
 * Each config defines how to extract article content from a particular news site.
 */

const DEFAULT_CONFIG = {
  name: "default",
  domain: null,
  selectors: {
    title: "h1",
    body: "article p, .article-body p, .story-body p, main p",
    date: "time[datetime], meta[property='article:published_time'], .date, .publish-date",
  },
  // Wait for this selector before extracting (ensures page is loaded)
  waitFor: "h1",
  // Timeout in ms for page load
  timeout: 15000,
};

const SOURCE_CONFIGS = [
  {
    name: "The Edge Malaysia",
    domain: "theedgemarkets.com",
    selectors: {
      title: "h1.article-heading, h1",
      body: "div.article-body p, div.field-item p",
      date: "time[datetime], span.date",
    },
    waitFor: "div.article-body, h1",
  },
  {
    name: "Reuters",
    domain: "reuters.com",
    selectors: {
      title: "h1[data-testid='Heading'], h1",
      body: "div.article-body__content p, div[data-testid='paragraph'] p, article p",
      date: "time[datetime], span[data-testid='publishing-date']",
    },
    waitFor: "article, h1",
  },
  {
    name: "Bernama",
    domain: "bernama.com",
    selectors: {
      title: "h1.post-title, h1",
      body: "div.post-content p, div.entry-content p",
      date: "time[datetime], span.post-date",
    },
    waitFor: "div.post-content, h1",
  },
  {
    name: "New Straits Times",
    domain: "nst.com.my",
    selectors: {
      title: "h1.article-title, h1",
      body: "div.article-body p, div.field-body p",
      date: "time[datetime], span.article-date",
    },
    waitFor: "div.article-body, h1",
  },
  {
    name: "The Star",
    domain: "thestar.com.my",
    selectors: {
      title: "h1.headline, h1",
      body: "div.story-body p, div#story-body p, article p",
      date: "time[datetime], p.date",
    },
    waitFor: "div.story-body, h1",
  },
  {
    name: "Bloomberg",
    domain: "bloomberg.com",
    selectors: {
      title: "h1.lede-text-v2__hed, h1",
      body: "div.body-content p, div.article-body p",
      date: "time[datetime]",
    },
    waitFor: "h1",
  },
];

/**
 * Detect the appropriate source config for a URL by matching its domain.
 * Returns the source-specific config or the default fallback.
 */
export function detectSource(url) {
  try {
    const hostname = new URL(url).hostname;
    const match = SOURCE_CONFIGS.find((c) =>
      hostname.includes(c.domain)
    );
    return {
      ...DEFAULT_CONFIG,
      ...match,
      selectors: {
        ...DEFAULT_CONFIG.selectors,
        ...(match?.selectors || {}),
      },
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

/**
 * Get a source config by name.
 */
export function getSourceConfig(name) {
  const match = SOURCE_CONFIGS.find(
    (c) => c.name.toLowerCase() === name.toLowerCase()
  );
  if (!match) return DEFAULT_CONFIG;
  return {
    ...DEFAULT_CONFIG,
    ...match,
    selectors: { ...DEFAULT_CONFIG.selectors, ...match.selectors },
  };
}

/**
 * Domains of known financial news sources. Used to scope API search queries
 * (Tavily, Exa, etc.) to trusted publishers.
 * Derived from SOURCE_CONFIGS plus additional sources without CSS selector support.
 */
export const FINANCIAL_DOMAINS = [
  ...SOURCE_CONFIGS.map((c) => c.domain),
  "kontan.co.id",
];

export { DEFAULT_CONFIG, SOURCE_CONFIGS };
