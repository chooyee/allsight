/**
 * Compatibility CLI entry point for the AI-controlled news crawler.
 *
 * Canonical entrypoint lives at `.claude/skills/news-crawler/run.js`
 * so the crawl workflow is colocated with its skill definition.
 */

import path from "path";
import { fileURLToPath } from "url";
import { main } from "../../.claude/skills/news-crawler/run.js";

const MODULE_PATH = fileURLToPath(import.meta.url);

function isDirectExecution() {
  return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === MODULE_PATH;
}

export { main };

if (isDirectExecution()) {
  main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}
