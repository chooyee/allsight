import fs from "fs";
import path from "path";
import { PATHS, slugify } from "../utils/config.js";
import {
  parseFrontmatter,
  serializeFrontmatter,
} from "../utils/frontmatter.js";

/** Ensure a directory exists. */
function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

/** Create the full vault directory tree for a bank. */
export function createBankVault(bankSlug) {
  const bankDir = path.join(PATHS.banks, bankSlug);
  ensureDir(path.join(bankDir, "sectors"));
  ensureDir(path.join(bankDir, "borrowers"));
  ensureDir(path.join(bankDir, "alerts"));
  return bankDir;
}

export function writePillar3Snapshot(bankName, pillar3Data) {
  const bankSlug = slugify(bankName);
  const bankDir = createBankVault(bankSlug);
  const borrowers = pillar3Data.borrowers || [];
  const sectors = pillar3Data.sectors || [];

  const meta = {
    bank_name: bankName,
    snapshot_date: new Date().toISOString().slice(0, 10),
    total_sectors: sectors.length,
    total_borrowers: borrowers.length,
  };

  const sectorList = sectors
    .map((s) => `- ${s.name}: RM${(s.exposure / 1e6).toFixed(0)}M`)
    .join("\n");

  const body = `# Pillar 3 Disclosure Snapshot\n\n## Sector Exposures\n\n${sectorList}\n\n## Borrower Count\n\n${borrowers.length} borrowers tracked.\n`;

  const filePath = path.join(bankDir, "pillar3_snapshot.md");
  fs.writeFileSync(filePath, serializeFrontmatter(meta, body), "utf-8");
  return filePath;
}

/** Write a borrower dossier markdown file. */
export function writeBorrowerDossier(bankName, borrower) {
  const bankSlug = slugify(bankName);
  const borrowerSlug = slugify(borrower.name);
  const dir = path.join(PATHS.banks, bankSlug, "borrowers");
  ensureDir(dir);
  const filePath = path.join(dir, `${borrowerSlug}.md`);

  const meta = {
    bank_name: bankName,
    borrower_name: borrower.name,
    sector: borrower.sector,
    exposure_value: borrower.exposure,
    risk_rating: borrower.risk_rating || "Medium",
    pillar3_reference: borrower.pillar3_reference || "Table 8.3",
    last_updated: new Date().toISOString().slice(0, 10),
  };

  const body = `# Borrower Risk Dossier

## Exposure Summary

Exposure Value: RM${(borrower.exposure / 1e6).toFixed(0)}M

Sector: ${borrower.sector}

Risk Rating: ${meta.risk_rating}

## News Signals

No signals yet.

## Risk Assessment

Pending review.
`;

  fs.writeFileSync(filePath, serializeFrontmatter(meta, body), "utf-8");
  return filePath;
}

/** Write a sector summary markdown file. */
export function writeSectorSummary(bankName, sector) {
  const bankSlug = slugify(bankName);
  const sectorSlug = slugify(sector.name);
  const dir = path.join(PATHS.banks, bankSlug, "sectors");
  ensureDir(dir);
  const filePath = path.join(dir, `${sectorSlug}.md`);

  const meta = {
    bank_name: bankName,
    sector_name: sector.name,
    exposure_value: sector.exposure,
    last_updated: new Date().toISOString().slice(0, 10),
  };

  const body = `# Sector Exposure Summary

## ${sector.name}

Total Exposure: RM${(sector.exposure / 1e6).toFixed(0)}M

## Risk Notes

No notes yet.
`;

  fs.writeFileSync(filePath, serializeFrontmatter(meta, body), "utf-8");
  return filePath;
}

/** Write a risk alert markdown file. */
export function writeRiskAlert(alert) {
  const bankSlug = slugify(alert.bank);
  const borrowerSlug = slugify(alert.borrower);
  const dateStr = new Date().toISOString().slice(0, 10);
  const alertDir = path.join(PATHS.banks, bankSlug, "alerts");
  ensureDir(alertDir);

  const filePath = path.join(alertDir, `${dateStr}-${borrowerSlug}.md`);

  const meta = {
    bank: alert.bank,
    borrower: alert.borrower,
    news_source: alert.news_source,
    pillar3_reference: alert.pillar3_reference,
    risk_score: alert.risk_score.toFixed(4),
    date: dateStr,
  };

  const body = `# Credit Deterioration Alert

## Summary

${alert.summary || "News indicates potential credit risk issues."}

## News Source

${alert.news_source} — ${alert.news_title || "See linked article"}

${alert.context_lines?.length ? `## Retrieved Context\n\n${alert.context_lines.map((line) => `- ${line}`).join("\n")}\n\n` : ""}${alert.recommended_actions?.length ? `## Recommended Actions\n\n${alert.recommended_actions.map((line) => `- ${line}`).join("\n")}\n\n` : ""}

## Action Required

Supervisor review required.
`;

  fs.writeFileSync(filePath, serializeFrontmatter(meta, body), "utf-8");
  return filePath;
}

/** Append a news signal entry to an existing borrower dossier. */
export function appendNewsSignal(bankName, borrowerName, signal) {
  const bankSlug = slugify(bankName);
  const borrowerSlug = slugify(borrowerName);
  const filePath = path.join(
    PATHS.banks,
    bankSlug,
    "borrowers",
    `${borrowerSlug}.md`
  );

  let content;
  try {
    content = fs.readFileSync(filePath, "utf-8");
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }

  const { meta, body } = parseFrontmatter(content);
  meta.last_updated = new Date().toISOString().slice(0, 10);

  const signalLine = `- ${signal.date} — ${signal.summary}`;
  let newBody = body;

  if (newBody.includes("No signals yet.")) {
    newBody = newBody.replace("No signals yet.", signalLine);
  } else if (newBody.includes("## Risk Assessment")) {
    newBody = newBody.replace(
      "## Risk Assessment",
      `${signalLine}\n\n## Risk Assessment`
    );
  } else {
    newBody += `\n${signalLine}\n`;
  }

  fs.writeFileSync(filePath, serializeFrontmatter(meta, newBody), "utf-8");
  return filePath;
}

// ---------------------------------------------------------------------------
//  UPDATE operations
// ---------------------------------------------------------------------------

/** Update frontmatter fields on any vault markdown file. Preserves body. */
function updateFileMeta(filePath, partialMeta) {
  let content;
  try {
    content = fs.readFileSync(filePath, "utf-8");
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
  const { meta, body } = parseFrontmatter(content);
  Object.assign(meta, partialMeta, {
    last_updated: new Date().toISOString().slice(0, 10),
  });
  fs.writeFileSync(filePath, serializeFrontmatter(meta, body), "utf-8");
  return filePath;
}

/** Update selected frontmatter fields on a borrower dossier. */
export function updateBorrowerMeta(bankName, borrowerName, partialMeta) {
  const filePath = path.join(
    PATHS.banks,
    slugify(bankName),
    "borrowers",
    `${slugify(borrowerName)}.md`
  );
  return updateFileMeta(filePath, partialMeta);
}

/** Update selected frontmatter fields on a sector summary. */
export function updateSectorMeta(bankName, sectorName, partialMeta) {
  const filePath = path.join(
    PATHS.banks,
    slugify(bankName),
    "sectors",
    `${slugify(sectorName)}.md`
  );
  return updateFileMeta(filePath, partialMeta);
}

/** Update selected frontmatter fields on a Pillar 3 snapshot. */
export function updatePillar3Meta(bankName, partialMeta) {
  const filePath = path.join(
    PATHS.banks,
    slugify(bankName),
    "pillar3_snapshot.md"
  );
  return updateFileMeta(filePath, partialMeta);
}

// ---------------------------------------------------------------------------
//  DELETE operations
// ---------------------------------------------------------------------------

/** Delete a single vault file. Returns true if deleted, false if not found. */
function deleteFile(filePath) {
  try {
    fs.unlinkSync(filePath);
    return true;
  } catch (err) {
    if (err.code === "ENOENT") return false;
    throw err;
  }
}

/** Delete a borrower dossier. */
export function deleteBorrowerDossier(bankName, borrowerName) {
  return deleteFile(
    path.join(
      PATHS.banks,
      slugify(bankName),
      "borrowers",
      `${slugify(borrowerName)}.md`
    )
  );
}

/** Delete a sector summary. */
export function deleteSectorSummary(bankName, sectorName) {
  return deleteFile(
    path.join(
      PATHS.banks,
      slugify(bankName),
      "sectors",
      `${slugify(sectorName)}.md`
    )
  );
}

/** Delete a risk alert by filename. */
export function deleteAlert(bankName, alertFilename) {
  return deleteFile(
    path.join(PATHS.banks, slugify(bankName), "alerts", alertFilename)
  );
}

/** Delete an entire bank vault directory and all its contents. */
export function deleteBankVault(bankName) {
  const bankDir = path.join(PATHS.banks, slugify(bankName));
  try {
    fs.rmSync(bankDir, { recursive: true });
    return true;
  } catch (err) {
    if (err.code === "ENOENT") return false;
    throw err;
  }
}
