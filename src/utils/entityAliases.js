import fs from "fs";
import path from "path";
import { PATHS } from "./config.js";

const DEFAULT_ENTITY_ALIAS_GROUPS = [
  {
    canonical: "Bank Negara Malaysia",
    aliases: [
      "BNM",
      "Bank Negara",
      "Central Bank of Malaysia",
    ],
  },
];

const ENTITY_ALIAS_FILE = path.join(PATHS.macro, "entity_aliases.md");

let cachedAliasGroups = null;
let cachedAliasMtime = null;

function normalizeAliasToken(value = "") {
  return String(value)
    .toLowerCase()
    .replace(/[.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function parseAliasMarkdown(content = "") {
  const groups = [];
  let current = null;

  for (const rawLine of String(content).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("# ")) continue;

    if (line.startsWith("## ")) {
      if (current?.canonical) {
        groups.push(current);
      }
      current = { canonical: line.slice(3).trim(), aliases: [] };
      continue;
    }

    if (line.startsWith("- ")) {
      if (!current) continue;
      const alias = line.slice(2).trim();
      if (alias) current.aliases.push(alias);
    }
  }

  if (current?.canonical) {
    groups.push(current);
  }

  return groups;
}

function loadAliasGroups() {
  try {
    if (!fs.existsSync(ENTITY_ALIAS_FILE)) {
      return DEFAULT_ENTITY_ALIAS_GROUPS;
    }

    const stats = fs.statSync(ENTITY_ALIAS_FILE);
    const nextMtime = stats.mtimeMs;
    if (cachedAliasGroups && cachedAliasMtime === nextMtime) {
      return cachedAliasGroups;
    }

    const content = fs.readFileSync(ENTITY_ALIAS_FILE, "utf-8");
    const parsed = parseAliasMarkdown(content);
    cachedAliasGroups = parsed.length ? parsed : DEFAULT_ENTITY_ALIAS_GROUPS;
    cachedAliasMtime = nextMtime;
    return cachedAliasGroups;
  } catch {
    return DEFAULT_ENTITY_ALIAS_GROUPS;
  }
}

function renderAliasMarkdown(groups = []) {
  const sections = groups
    .map((group) => ({
      canonical: String(group.canonical || "").trim(),
      aliases: [...new Set((group.aliases || []).map((alias) => String(alias || "").trim()).filter(Boolean))],
    }))
    .filter((group) => group.canonical)
    .sort((left, right) => left.canonical.localeCompare(right.canonical))
    .map((group) => `## ${group.canonical}\n${group.aliases.map((alias) => `- ${alias}`).join("\n")}`);

  return [
    "# Entity Aliases",
    "",
    "Treat each section heading as the canonical entity name. Treat bullet items below it as equivalent names, abbreviations, or alternate spellings that should resolve to the same entity.",
    "",
    ...sections,
    "",
  ].join("\n");
}

function saveAliasGroups(groups = []) {
  fs.mkdirSync(PATHS.macro, { recursive: true });
  fs.writeFileSync(ENTITY_ALIAS_FILE, renderAliasMarkdown(groups), "utf-8");
  cachedAliasGroups = null;
  cachedAliasMtime = null;
}

function buildAliasMap() {
  const aliasToCanonical = new Map();

  for (const group of loadAliasGroups()) {
    const canonical = String(group.canonical || "").trim();
    if (!canonical) continue;

    for (const alias of [canonical, ...(group.aliases || [])]) {
      const normalized = normalizeAliasToken(alias);
      if (!normalized) continue;
      aliasToCanonical.set(normalized, canonical);
    }
  }

  return aliasToCanonical;
}

export function canonicalizeEntityName(name = "") {
  const trimmed = String(name || "").trim();
  if (!trimmed) return "";
  const aliasToCanonical = buildAliasMap();
  return aliasToCanonical.get(normalizeAliasToken(trimmed)) || trimmed;
}

export function namesReferToSameEntity(left = "", right = "") {
  const normalizedLeft = normalizeAliasToken(canonicalizeEntityName(left));
  const normalizedRight = normalizeAliasToken(canonicalizeEntityName(right));
  return Boolean(normalizedLeft) && normalizedLeft === normalizedRight;
}

export function getEntityAliases(name = "") {
  const canonical = canonicalizeEntityName(name);
  const group = loadAliasGroups().find((entry) => entry.canonical === canonical);
  if (!group) return [];
  return [...new Set(group.aliases.filter(Boolean))];
}

export function textMentionsEntityAlias(text = "", entityName = "") {
  const haystack = normalizeAliasToken(text);
  if (!haystack) return false;

  const canonical = canonicalizeEntityName(entityName);
  const terms = new Set([canonical, ...getEntityAliases(canonical)]);
  for (const term of terms) {
    const normalizedTerm = normalizeAliasToken(term);
    if (normalizedTerm && haystack.includes(normalizedTerm)) {
      return true;
    }
  }

  return false;
}

export function listEntityAliasGroups() {
  return loadAliasGroups().map((group) => ({
    canonical: group.canonical,
    aliases: [...new Set(group.aliases.filter(Boolean))],
  }));
}

export function addEntityAlias(canonicalName = "", aliasName = "") {
  const canonical = canonicalizeEntityName(canonicalName);
  const alias = String(aliasName || "").trim();

  if (!canonical) {
    throw new Error("canonical name is required");
  }
  if (!alias) {
    throw new Error("alias is required");
  }

  const aliasCanonical = canonicalizeEntityName(alias);
  if (aliasCanonical && aliasCanonical !== alias && aliasCanonical !== canonical) {
    throw new Error(`alias already belongs to canonical entity: ${aliasCanonical}`);
  }

  const groups = listEntityAliasGroups();
  let group = groups.find((entry) => entry.canonical === canonical);

  if (!group) {
    group = { canonical, aliases: [] };
    groups.push(group);
  }

  if (!namesReferToSameEntity(alias, canonical)) {
    group.aliases.push(alias);
  }

  group.aliases = [...new Set(group.aliases.filter(Boolean))].sort((left, right) => left.localeCompare(right));
  saveAliasGroups(groups);
  return { canonical: group.canonical, aliases: group.aliases };
}