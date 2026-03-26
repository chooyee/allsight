# Graph Context

This folder is the structured relationship layer for institutions, borrowers, sectors, exposures, and cross-bank analysis.

## Local Rules

- Use the graph for canonical relationship queries and exposure lookups.
- Keep entity identifiers stable and filesystem-safe so graph records align with vault folders and markdown files.
- Prefer explicit relationship traversal over duplicating business logic in downstream agents.
- Queries should support supervisory analysis first: shared borrowers, sector concentration, and bank-specific exposure context.

## Output Expectations

- Graph reads should return data shaped for downstream risk, ingestion, and reporting workflows.
- Graph writes should preserve idempotency and avoid creating duplicate entities for the same bank, borrower, or sector.