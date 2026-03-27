import { analyzeArticle } from "./articleAnalyzer.js";

let lastAnalysis = null;

export async function extractEntities(text) {
  const analysis = await analyzeArticle(text);
  lastAnalysis = analysis;
  return analysis.matchedBorrowers;
}

export function getLastAnalysis() {
  return lastAnalysis;
}

export async function extractArticleModel(text) {
  const analysis = await analyzeArticle(text);
  lastAnalysis = analysis;
  return analysis;
}