import { analyzeArticle } from "./articleAnalyzer.js";

// Cache the last analysis result so newsIngestion can retrieve sentiment + impacts
// without making a second LLM call.
let lastAnalysis = null;

/**
 * Extract known borrower entities from text using unified LLM analysis.
 * Also caches sentiment and impact results for downstream use.
 *
 * @param {string} text - News article body or title
 * @returns {Array<{borrower_id: string, borrower_name: string, sector_id: string, confidence: number}>}
 */
export async function extractEntities(text) {
  const analysis = await analyzeArticle(text);
  lastAnalysis = analysis;
  return analysis.matchedBorrowers;
}

/**
 * Retrieve the cached analysis from the last extractEntities call.
 * Returns sentiment and impacts without an additional LLM call.
 *
 * @returns {{ sentiment: { score: number, rationale: string }, impacts: Array } | null}
 */
export function getLastAnalysis() {
  return lastAnalysis;
}
