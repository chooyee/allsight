import OpenAI from "openai";
import {
  findExposedBanks,
  findSectorConcentration,
  getBorrowerNeighborhood,
} from "../graph/graphQueries.js";
import { extractEntities } from "../ingestion/entityExtractor.js";
import { ingestNews, searchSimilarNews } from "../ingestion/newsIngestion.js";
import {
  findBorrowerDossiers,
  findSectorSummaries,
  listAlerts,
} from "../vault/vaultReader.js";
import { LLM, isReasoningModel } from "../utils/config.js";

const SYNTHESIS_MODEL = LLM.model;

let openai = null;

function getOpenAI() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || apiKey === "sk-your-key-here") return null;
  if (openai) return openai;
  openai = new OpenAI({ apiKey });
  return openai;
}

function toSectorDisplay(sectorId) {
  return sectorId.replace(/^sector-/, "").replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

function dedupeBy(items, keyFn) {
  const seen = new Set();
  const results = [];

  for (const item of items) {
    const key = keyFn(item);
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(item);
  }

  return results;
}

function buildDeterministicBrief(article, retrieval) {
  const borrowerSignals = retrieval.borrowers.map((borrower) => {
    const exposureSummary = borrower.exposedBanks
      .map((bank) => `${bank.bank} RM${(bank.exposure / 1e6).toFixed(0)}M`)
      .join(", ");
    return `${borrower.borrower}: exposed banks ${exposureSummary || "none"}`;
  });

  const systemicSignals = retrieval.borrowers.flatMap((borrower) => {
    if (borrower.overlaps.length === 0) return [];
    return borrower.overlaps.map(
      (row) => `${row.borrower} shared by ${row.bank1} and ${row.bank2}`
    );
  });

  return {
    summary: `Article \"${article.title}\" touches ${retrieval.borrowers.length} monitored borrower(s) across ${retrieval.totals.exposedBanks} exposed bank link(s).`,
    riskSignals: borrowerSignals.slice(0, 6),
    systemicImplications: systemicSignals.slice(0, 6),
    recommendedActions: [
      "Review linked borrower dossiers and prior alerts before escalating.",
      "Compare the article against similar historical news and cross-bank overlaps.",
      "Assess whether sector concentration or shared exposures warrant coordinated supervisory follow-up.",
    ],
  };
}

async function synthesizeInvestigationBrief(article, retrieval) {
  const client = getOpenAI();
  if (!client) {
    return buildDeterministicBrief(article, retrieval);
  }

  const prompt = {
    article,
    retrieval,
  };

  const response = await client.chat.completions.create({
    model: SYNTHESIS_MODEL,
    ...(!isReasoningModel(SYNTHESIS_MODEL) && { temperature: 0.1 }),
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: "You are a supervisory analyst for a multi-bank systemic risk platform. Use the retrieved graph, vault, and prior-news context to produce a concise investigation brief. Return JSON with keys: summary, riskSignals, systemicImplications, recommendedActions.",
      },
      {
        role: "user",
        content: JSON.stringify(prompt),
      },
    ],
  });

  try {
    return JSON.parse(response.choices[0].message.content);
  } catch {
    return buildDeterministicBrief(article, retrieval);
  }
}

export async function retrieveGraphRagContext(article, ingestionResult = null) {
  const fullText = `${article.title}\n\n${article.body}`;
  const matchedBorrowers = ingestionResult?.matchedBorrowers?.length
    ? ingestionResult.matchedBorrowers
    : await extractEntities(fullText);

  const similarNews = await searchSimilarNews(fullText, 6, {
    excludeEventId: ingestionResult?.eventId,
  });
  const borrowers = [];

  for (const borrower of dedupeBy(matchedBorrowers, (item) => item.borrower_id)) {
    const sectorName = toSectorDisplay(borrower.sector_id);
    const [neighborhood, exposedBanks, sectorExposure, borrowerDossiers, sectorSummaries] = await Promise.all([
      getBorrowerNeighborhood(borrower.borrower_name),
      findExposedBanks(borrower.borrower_name),
      findSectorConcentration(sectorName),
      Promise.resolve(findBorrowerDossiers(borrower.borrower_name)),
      Promise.resolve(findSectorSummaries(sectorName)),
    ]);

    const priorAlerts = dedupeBy(
      exposedBanks.flatMap((bank) =>
        listAlerts(bank.bank).filter((alert) => alert.meta.borrower === borrower.borrower_name)
      ),
      (alert) => `${alert.filename}:${alert.meta.date}`
    );

    borrowers.push({
      borrower: borrower.borrower_name,
      borrower_id: borrower.borrower_id,
      sector_id: borrower.sector_id,
      sector_name: sectorName,
      exposedBanks,
      recentNews: neighborhood.news,
      overlaps: neighborhood.overlaps,
      sectorExposure,
      borrowerDossiers,
      sectorSummaries,
      priorAlerts,
    });
  }

  return {
    article: {
      title: article.title,
      source: article.source,
      date: article.date,
      url: article.url,
    },
    similarNews,
    borrowers,
    totals: {
      matchedBorrowers: borrowers.length,
      exposedBanks: borrowers.reduce((sum, borrower) => sum + borrower.exposedBanks.length, 0),
      priorAlerts: borrowers.reduce((sum, borrower) => sum + borrower.priorAlerts.length, 0),
      similarNews: similarNews.length,
    },
  };
}

export async function investigateArticle(article, ingestionResult = null) {
  const retrieval = await retrieveGraphRagContext(article, ingestionResult);
  const brief = await synthesizeInvestigationBrief(article, retrieval);

  return {
    retrieval,
    brief,
  };
}

export async function runGraphRagAlertFlow(article) {
  const ingestionResult = await ingestNews(article);
  const investigation = await investigateArticle(article, ingestionResult);

  return {
    ingestionResult,
    investigation,
  };
}

export async function investigateBorrower(borrowerName) {
  const article = {
    title: `Borrower investigation: ${borrowerName}`,
    body: borrowerName,
    source: "system",
    date: new Date().toISOString().slice(0, 10),
    url: "about:blank",
  };

  const retrieval = await retrieveGraphRagContext(article, {
    matchedBorrowers: await extractEntities(borrowerName),
  });
  const brief = await synthesizeInvestigationBrief(article, retrieval);

  return { retrieval, brief };
}