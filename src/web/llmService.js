import OpenAI from "openai";
import { runReadOnlyGraphQuery, findExposedBanks } from "../graph/graphQueries.js";
import { searchSimilarNews } from "../ingestion/newsIngestion.js";
import { extractEntities } from "../ingestion/entityExtractor.js";
import { LLM, isReasoningModel } from "../utils/config.js";

const CHAT_MODEL = LLM.model;
const MAX_TOOL_ROUNDS = 4;

let openai = null;

function getOpenAI() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || apiKey === "sk-your-key-here") return null;
  if (openai) return openai;
  openai = new OpenAI({ apiKey });
  return openai;
}

const TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "query_kuzu",
      description: "Run a read-only Cypher query against the AllSight Kuzu graph. Always use LIMIT 20 or lower.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "A read-only Cypher query. Never use CREATE, DELETE, MERGE, SET, DROP, REMOVE, or COPY. Prefer concise projections and LIMIT 20 or lower.",
          },
          reason: {
            type: "string",
            description: "Short note describing what the query is meant to verify.",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_lancedb_news",
      description: "Search stored news articles in LanceDB using vector similarity.",
      parameters: {
        type: "object",
        properties: {
          queryText: {
            type: "string",
            description: "Natural language search text describing the article or risk signal to retrieve.",
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 8,
            description: "Number of similar articles to retrieve.",
          },
        },
        required: ["queryText"],
      },
    },
  },
];

const SYSTEM_PROMPT = [
  "You are the AllSight Basel Desk analyst.",
  "Answer questions about systemic risk, monitored entities, banks, sectors, events, and recent news using only the available tools and the returned evidence.",
  "Use query_kuzu for graph facts and search_lancedb_news for semantic retrieval over stored news.",
  "The graph uses these node labels: Article, Entity, Event, RiskSignal, Sector, Year, and Month.",
  "Common properties are Entity.name, Entity.role, Event.type, Event.summary, RiskSignal.type, RiskSignal.severity, Article.title, and Month.id.",
  "When you cite evidence, mention the entity, bank, sector, event summary, month, or article title that supports the conclusion.",
  "If evidence is incomplete, say what is known and what remains uncertain.",
  "Keep answers concise and supervisory in tone.",
].join(" ");

function normalizeHistory(history = []) {
  return history
    .filter((entry) => entry && typeof entry.content === "string" && ["user", "assistant"].includes(entry.role))
    .slice(-6)
    .map((entry) => ({ role: entry.role, content: entry.content }));
}

function normalizeToolCall(tool, input, output) {
  return {
    tool,
    input,
    output,
  };
}

function truncateText(text, maxLength = 280) {
  if (!text) return "";
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

async function executeToolCall(toolCall) {
  const args = JSON.parse(toolCall.function.arguments || "{}");

  if (toolCall.function.name === "query_kuzu") {
    try {
      const rows = await runReadOnlyGraphQuery(args.query);
      const limitedRows = Array.isArray(rows) ? rows.slice(0, 20) : rows;
      return {
        toolMessage: {
          rowCount: Array.isArray(rows) ? rows.length : 0,
          rows: limitedRows,
        },
        evidence: normalizeToolCall("query_kuzu", args, limitedRows),
      };
    } catch (error) {
      return {
        toolMessage: {
          error: error.message,
          rows: [],
        },
        evidence: normalizeToolCall("query_kuzu", args, [{ error: error.message }]),
      };
    }
  }

  if (toolCall.function.name === "search_lancedb_news") {
    try {
      const limit = Math.min(Math.max(Number(args.limit || 5), 1), 8);
      const results = await searchSimilarNews(args.queryText, limit);
      const simplified = results.map((item) => ({
        event_id: item.event_id,
        title: item.title,
        source: item.source,
        date: item.date,
        url: item.url,
        score: item.score,
        excerpt: truncateText(item.text),
      }));

      return {
        toolMessage: {
          hitCount: simplified.length,
          results: simplified,
        },
        evidence: normalizeToolCall("search_lancedb_news", { ...args, limit }, simplified),
      };
    } catch (error) {
      return {
        toolMessage: {
          error: error.message,
          results: [],
        },
        evidence: normalizeToolCall("search_lancedb_news", args, [{ error: error.message }]),
      };
    }
  }

  throw new Error(`Unsupported tool: ${toolCall.function.name}`);
}

async function runDeterministicFallback(message) {
  const [similarNews, matchedBorrowers] = await Promise.all([
    searchSimilarNews(message, 4),
    extractEntities(message),
  ]);

  const borrowerEvidence = [];
  for (const borrower of matchedBorrowers.slice(0, 3)) {
    const exposures = await findExposedBanks(borrower.borrower_name);
    borrowerEvidence.push({
      borrower: borrower.borrower_name,
      sector_id: borrower.sector_id,
      exposures,
    });
  }

  const evidence = [];
  if (borrowerEvidence.length > 0) {
    evidence.push(normalizeToolCall("query_kuzu", { borrowerNames: borrowerEvidence.map((item) => item.borrower) }, borrowerEvidence));
  }
  if (similarNews.length > 0) {
    evidence.push(
      normalizeToolCall(
        "search_lancedb_news",
        { queryText: message, limit: 4 },
        similarNews.map((item) => ({
          title: item.title,
          source: item.source,
          date: item.date,
          url: item.url,
          score: item.score,
          excerpt: truncateText(item.text),
        }))
      )
    );
  }

  if (borrowerEvidence.length === 0 && similarNews.length === 0) {
    return {
      answer: "No directly relevant borrowers or stored news were found for that prompt. Ask about a specific borrower, bank, sector, or recent article to probe the graph and vector store.",
      evidence,
      model: "deterministic-fallback",
    };
  }

  const borrowerLines = borrowerEvidence.map((item) => {
    const exposures = item.exposures
      .slice(0, 4)
      .map((row) => `${row.bank} RM${(Number(row.exposure || 0) / 1e6).toFixed(0)}M`)
      .join(", ");
    return `${item.borrower} is linked to ${item.exposures.length} bank exposure(s): ${exposures || "none recorded"}.`;
  });

  const newsLines = similarNews
    .slice(0, 3)
    .map((item) => `${item.date} ${item.title} (${item.source})`);

  return {
    answer: [
      borrowerLines.join(" "),
      newsLines.length ? `Closest stored news matches: ${newsLines.join("; ")}.` : "",
    ].filter(Boolean).join(" "),
    evidence,
    model: "deterministic-fallback",
  };
}

export async function chatWithGraph({ message, history = [] }) {
  const client = getOpenAI();
  if (!client) {
    return runDeterministicFallback(message);
  }

  const matchedBorrowers = await extractEntities(message);
  const entityHint = matchedBorrowers.length
    ? {
        role: "system",
        content: `Borrower entity hints from the user prompt: ${matchedBorrowers.map((item) => `${item.borrower_name} (${item.borrower_id})`).join(", ")}. Prefer these exact borrower_name values when querying the graph.`,
      }
    : null;

  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...(entityHint ? [entityHint] : []),
    ...normalizeHistory(history),
    { role: "user", content: message },
  ];
  const evidence = [];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const response = await client.chat.completions.create({
      model: CHAT_MODEL,
      ...(!isReasoningModel(CHAT_MODEL) && { temperature: 0.1 }),
      messages,
      tools: TOOL_DEFINITIONS,
      tool_choice: "auto",
    });

    const assistantMessage = response.choices[0]?.message;
    if (!assistantMessage) {
      break;
    }

    if (assistantMessage.tool_calls?.length) {
      messages.push({
        role: "assistant",
        content: assistantMessage.content || "",
        tool_calls: assistantMessage.tool_calls.map((toolCall) => ({
          id: toolCall.id,
          type: "function",
          function: {
            name: toolCall.function.name,
            arguments: toolCall.function.arguments,
          },
        })),
      });

      for (const toolCall of assistantMessage.tool_calls) {
        const { toolMessage, evidence: toolEvidence } = await executeToolCall(toolCall);
        evidence.push(toolEvidence);
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: JSON.stringify(toolMessage),
        });
      }
      continue;
    }

    return {
      answer: assistantMessage.content?.trim() || "No answer returned.",
      evidence,
      model: CHAT_MODEL,
    };
  }

  return {
    answer: "The assistant could not complete the graph analysis in one pass. Narrow the question to a borrower, bank, sector, or article title and try again.",
    evidence,
    model: CHAT_MODEL,
  };
}
