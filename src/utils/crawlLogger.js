import fs from "fs";
import path from "path";
import { PATHS } from "./config.js";

const LOG_DIR = path.join(PATHS.root, "log");
const LOG_PREFIX = "[NEWS-SCRAPING-FLOW]";

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function getLogFilePath() {
  const date = new Date().toISOString().slice(0, 10);
  return path.join(LOG_DIR, `news-crawl-${date}.log`);
}

function timestamp() {
  return new Date().toISOString();
}

function formatMessage(level, tag, message, data) {
  const ts = timestamp();
  let line = `${ts} ${LOG_PREFIX} [${level}] [${tag}] ${message}`;
  if (data !== undefined) {
    const serialized = typeof data === "string" ? data : JSON.stringify(data, null, 2);
    line += `\n${serialized}`;
  }
  return line;
}

function writeLine(line) {
  ensureLogDir();
  const filePath = getLogFilePath();
  fs.appendFileSync(filePath, line + "\n\n", "utf-8");
}

export function crawlLog(tag, message, data) {
  const line = formatMessage("INFO", tag, message, data);
  writeLine(line);
}

export function crawlWarn(tag, message, data) {
  const line = formatMessage("WARN", tag, message, data);
  writeLine(line);
}

export function crawlError(tag, message, data) {
  const line = formatMessage("ERROR", tag, message, data);
  writeLine(line);
}

export function crawlDebug(tag, message, data) {
  const line = formatMessage("DEBUG", tag, message, data);
  writeLine(line);
}
