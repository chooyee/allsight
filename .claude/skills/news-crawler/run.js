import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { runCrawlSession } from "../../../src/ingestion/crawlAgent.js";
import { closeGraph } from "../../../src/graph/graphClient.js";
import { PATHS } from "../../../src/utils/config.js";

const DEFAULT_START_URLS = ["https://theedgemarkets.com"];
const MODULE_PATH = fileURLToPath(import.meta.url);

function isDirectExecution() {
  return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === MODULE_PATH;
}

export async function main(argv = process.argv.slice(2)) {
  if (!process.env.OPENAI_API_KEY || process.env.OPENAI_API_KEY === "sk-your-key-here") {
    console.error("Error: OPENAI_API_KEY environment variable is required.");
    console.error("Set it via: export OPENAI_API_KEY=sk-...");
    process.exit(1);
  }

  const startUrls = argv.length > 0 ? argv : DEFAULT_START_URLS;
  const maxSteps = parseInt(process.env.MAX_STEPS || "20", 10);
  const delayMs = parseInt(process.env.CRAWL_DELAY || "1000", 10);

  console.log("═══════════════════════════════════════════════");
  console.log("  AllSight — AI News Crawler");
  console.log("═══════════════════════════════════════════════\n");
  console.log(`Start URLs: ${startUrls.join(", ")}`);
  console.log(`Max steps: ${maxSteps}`);
  console.log(`Delay: ${delayMs}ms\n`);

  const { articles, alerts, log } = await runCrawlSession(startUrls, {
    maxSteps,
    delayMs,
  });

  console.log("\n── Results ──\n");

  if (articles.length > 0) {
    console.log(`Articles extracted (${articles.length}):`);
    for (const article of articles) {
      console.log(`  - ${article.title} (${article.source})`);
    }
  } else {
    console.log("No articles extracted.");
  }

  if (alerts.length > 0) {
    console.log(`\nAlerts generated (${alerts.length}):`);
    for (const alert of alerts) {
      console.log(`  - ${alert.bank} → ${alert.borrower}: score=${alert.risk_score.toFixed(4)}`);
    }
  }

  const logDir = path.join(PATHS.root, ".data", "crawl-logs");
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = path.join(
    logDir,
    `crawl-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`
  );
  fs.writeFileSync(
    logFile,
    JSON.stringify({ startUrls, log, articles: articles.length, alerts: alerts.length }, null, 2)
  );
  console.log(`\nCrawl log saved: ${logFile}`);

  closeGraph();

  return { articles, alerts, log };
}

if (isDirectExecution()) {
  main().catch((error) => {
    console.error("Fatal error:", error);
    process.exit(1);
  });
}