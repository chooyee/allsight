import fs from "fs";
import path from "path";
import { PATHS, slugify, deslugify } from "../utils/config.js";
import { parseFrontmatter } from "../utils/frontmatter.js";

function readFrontmatterFile(filePath) {
  try {
    return parseFrontmatter(fs.readFileSync(filePath, "utf-8"));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

function listVaultDir(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".md"))
      .map((f) => {
        const content = fs.readFileSync(path.join(dir, f), "utf-8");
        return { ...parseFrontmatter(content), filename: f };
      });
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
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
  return listVaultDir(path.join(PATHS.banks, slugify(bankName), "borrowers"));
}

/** List all sector summaries for a bank. Returns array of { meta, body, filename }. */
export function listSectorSummaries(bankName) {
  return listVaultDir(path.join(PATHS.banks, slugify(bankName), "sectors"));
}

/** List all alerts for a bank. Returns array of { meta, body, filename }. */
export function listAlerts(bankName) {
  return listVaultDir(path.join(PATHS.banks, slugify(bankName), "alerts"));
}

/** List all bank slugs present in the vault. */
export function listBanks() {
  try {
    return fs
      .readdirSync(PATHS.banks)
      .filter((f) => fs.statSync(path.join(PATHS.banks, f)).isDirectory());
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

/** Find borrower dossiers across all banks for the same borrower. */
export function findBorrowerDossiers(borrowerName) {
  return listBanks()
    .map((bankSlug) => {
      const bankName = deslugify(bankSlug);
      const dossier = readBorrowerDossier(bankName, borrowerName);
      if (!dossier) return null;
      return { bank: bankName, ...dossier };
    })
    .filter(Boolean);
}

/** Find sector summaries across all banks for the same sector. */
export function findSectorSummaries(sectorName) {
  return listBanks()
    .map((bankSlug) => {
      const bankName = deslugify(bankSlug);
      const summary = readSectorSummary(bankName, sectorName);
      if (!summary) return null;
      return { bank: bankName, ...summary };
    })
    .filter(Boolean);
}
