import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "../..");

export const PATHS = {
  root: PROJECT_ROOT,
  claude: path.join(PROJECT_ROOT, ".claude"),
  skills: path.join(PROJECT_ROOT, ".claude", "skills"),
  vault: path.join(PROJECT_ROOT, "vault"),
  banks: path.join(PROJECT_ROOT, "vault", "banks"),
  macro: path.join(PROJECT_ROOT, "vault", "macro"),
  kuzuDb: path.join(PROJECT_ROOT, ".data", "kuzu"),
  lanceDb: path.join(PROJECT_ROOT, ".data", "lance"),
};

export const RISK = {
  alertThreshold: 0.1,
  defaultSentiment: -0.6,
  defaultSectorWeight: 1.0,
};

export const LLM = {
  model: process.env.LLM_MODEL || "gpt-5-nano",
};

export const EMBEDDING = {
  model: "text-embedding-3-small",
  dimensions: 256,
};

export const STORAGE = {
  // Phase 3 default: keep operational risk state in graph; vault writes optional.
  enableVaultRiskProjection: process.env.ENABLE_VAULT_RISK_PROJECTION === "true",
};

/** Returns true for reasoning models that don't support temperature. */
export function isReasoningModel(model = LLM.model) {
  return /^(o[1-9]|gpt-5)/.test(model);
}

/** Convert a name to a filesystem-safe slug. */
export function slugify(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Convert a slug back to a title-cased display name. */
export function deslugify(slug) {
  return slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
