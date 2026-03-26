import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { runOsintSession } from "../../../src/ingestion/osintAgent.js";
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

  // Parse --bank flag
  let targetBank = null;
  const positionalArgs = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--bank" && i + 1 < argv.length) {
      targetBank = argv[++i];
    } else {
      positionalArgs.push(argv[i]);
    }
  }

  if (!targetBank) {
    console.error("Error: --bank <name> is required.");
    console.error("Usage: node run.js --bank Maybank [startUrl1] [startUrl2]");
    process.exit(1);
  }

  const startUrls = positionalArgs.length > 0 ? positionalArgs : DEFAULT_START_URLS;
  const maxSteps = parseInt(process.env.MAX_STEPS || "20", 10);
  const delayMs = parseInt(process.env.CRAWL_DELAY || "1000", 10);

  console.log("═══════════════════════════════════════════════");
  console.log("  AllSight — Bank OSINT Crawler");
  console.log("═══════════════════════════════════════════════\n");
  console.log(`Target bank: ${targetBank}`);
  console.log(`Start URLs: ${startUrls.join(", ")}`);
  console.log(`Max steps: ${maxSteps}`);
  console.log(`Delay: ${delayMs}ms\n`);

  const { articles, intel, log } = await runOsintSession(targetBank, startUrls, {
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

  if (intel.personnel.length > 0) {
    console.log(`\nPersonnel identified (${intel.personnel.length}):`);
    for (const p of intel.personnel) {
      console.log(`  - ${p.name} — ${p.role || "Unknown role"}`);
    }
  }

  if (intel.partners.length > 0) {
    console.log(`\nBusiness partners (${intel.partners.length}):`);
    for (const p of intel.partners) {
      console.log(`  - ${p.name} — ${p.relationship || "Unknown"}`);
    }
  }

  const logDir = path.join(PATHS.root, ".data", "osint-logs");
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = path.join(
    logDir,
    `osint-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`
  );
  fs.writeFileSync(
    logFile,
    JSON.stringify({ targetBank, startUrls, log, articles: articles.length, intel }, null, 2)
  );
  console.log(`\nOSINT log saved: ${logFile}`);

  return { articles, intel, log };
}

if (isDirectExecution()) {
  main().catch((error) => {
    console.error("Fatal error:", error);
    process.exit(1);
  });
}
