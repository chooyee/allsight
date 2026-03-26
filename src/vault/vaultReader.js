import fs from "fs";
import path from "path";
import { PATHS, slugify } from "../utils/config.js";
import { parseFrontmatter } from "../utils/frontmatter.js";

function readFrontmatterFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return parseFrontmatter(fs.readFileSync(filePath, "utf-8"));
}

/** Read and parse a borrower dossier. Returns { meta, body } or null. */
export function readBorrowerDossier(bankName, borrowerName) {
  const filePath = path.join(
    PATHS.banks,
    slugify(bankName),
    "borrowers",
    `${slugify(borrowerName)}.md`
  );
  return readFrontmatterFile(filePath);
}

/** Read and parse a sector summary. Returns { meta, body } or null. */
export function readSectorSummary(bankName, sectorName) {
  const filePath = path.join(
    PATHS.banks,
    slugify(bankName),
    "sectors",
    `${slugify(sectorName)}.md`
  );
  return readFrontmatterFile(filePath);
}

/** List all borrower dossiers for a bank. Returns array of { meta, body, filename }. */
export function listBorrowerDossiers(bankName) {
  const dir = path.join(PATHS.banks, slugify(bankName), "borrowers");
  if (!fs.existsSync(dir)) return [];

  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const content = fs.readFileSync(path.join(dir, f), "utf-8");
      return { ...parseFrontmatter(content), filename: f };
    });
}

/** List all sector summaries for a bank. Returns array of { meta, body, filename }. */
export function listSectorSummaries(bankName) {
  const dir = path.join(PATHS.banks, slugify(bankName), "sectors");
  if (!fs.existsSync(dir)) return [];

  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const content = fs.readFileSync(path.join(dir, f), "utf-8");
      return { ...parseFrontmatter(content), filename: f };
    });
}

/** List all alerts for a bank. Returns array of { meta, body, filename }. */
export function listAlerts(bankName) {
  const dir = path.join(PATHS.banks, slugify(bankName), "alerts");
  if (!fs.existsSync(dir)) return [];

  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const content = fs.readFileSync(path.join(dir, f), "utf-8");
      return { ...parseFrontmatter(content), filename: f };
    });
}

/** List all bank slugs present in the vault. */
export function listBanks() {
  if (!fs.existsSync(PATHS.banks)) return [];
  return fs
    .readdirSync(PATHS.banks)
    .filter((f) =>
      fs.statSync(path.join(PATHS.banks, f)).isDirectory()
    );
}

/** Find borrower dossiers across all banks for the same borrower. */
export function findBorrowerDossiers(borrowerName) {
  return listBanks()
    .map((bankSlug) => {
      const bankName = bankSlug.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
      const dossier = readBorrowerDossier(bankName, borrowerName);
      if (!dossier) return null;

      return {
        bank: bankName,
        ...dossier,
      };
    })
    .filter(Boolean);
}

/** Find sector summaries across all banks for the same sector. */
export function findSectorSummaries(sectorName) {
  return listBanks()
    .map((bankSlug) => {
      const bankName = bankSlug.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
      const summary = readSectorSummary(bankName, sectorName);
      if (!summary) return null;

      return {
        bank: bankName,
        ...summary,
      };
    })
    .filter(Boolean);
}
