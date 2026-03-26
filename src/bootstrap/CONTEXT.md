# Bootstrap Context

This folder initializes supervised institutions from Pillar 3 or other structured exposure data.

## Local Rules

- Treat input disclosure data as the authoritative source for initial institution, sector, and borrower state.
- Preserve traceability between graph records and vault records by carrying bank names, sector names, borrower names, and disclosure references consistently.
- Prefer deterministic transformations over inferred enrichment during bootstrap.
- Write the resulting state to both the graph and the vault so later agents can reason over either layer.

## Output Expectations

- Institution, sector, and borrower entities should be created idempotently.
- Vault documents should be readable by supervisors and include enough structured metadata for later automation.