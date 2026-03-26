# Ingestion Context

This folder owns web crawling, scraping, extraction, and article ingestion.

## Local Rules

- The crawler should focus on financially material signals tied to monitored borrowers or monitored sectors.
- The crawler must choose one browser action at a time and keep decisions machine-readable.
- News ingestion should prefer evidence-rich reporting over commentary, opinion, or generic market noise.
- When possible, use the vault hierarchy to understand which banks, borrowers, and sectors are already monitored before exploring new pages.

## Output Expectations

- Browser actions should remain deterministic JSON decisions.
- Extracted articles should be suitable for downstream ingestion and risk evaluation without extra rewriting.