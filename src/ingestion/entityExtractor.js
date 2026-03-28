import { analyzeArticle } from "./articleAnalyzer.js";

/**
 * Analyze an article: extract entities, compute sentiment, classify impacts.
 * Returns the full analysis object from analyzeArticle.
 */
export async function extractEntities(text) {
  return analyzeArticle(text);
}
