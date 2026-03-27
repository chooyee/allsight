# Macro Context

This folder computes system-level macro stress monitoring indicators for supervisors.

## Local Rules

- Prioritize auditable formulas and reproducible transforms over black-box scoring.
- Preserve explicit provider provenance (IMF PortWatch, AISStream, Yahoo Finance, BIS/BNM, ACLED, GDELT) in every payload.
- Degrade gracefully with cached data when upstream APIs are unavailable or rate-limited.
- Persist important outputs to `.data/macro` and `vault/macro` for durable supervisory memory.

## Output Expectations

- Aggregate RSI is bounded between 0 and 100 and decomposed into weighted components.
- Strait-level stress scores include all monitored corridors and clearly expose source health.
- Predictive anomalies explain their trigger and data lineage.
