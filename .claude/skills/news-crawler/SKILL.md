---
name: allsight-finance-crawler
description: Targeted extraction of credit-risk signals from regional financial news (The Edge, Bursa, Bloomberg, Kontan).
when_to_use: Use to refresh the risk-state of entities found in the /vault/ folders.
entrypoint: run.js
---

# News Crawler Skill (AllSight Optimized)

## Inputs
- `target_entities`: Array of names (Borrowers/Banks) pulled from `/vault/`
- `target_sectors`: Array of sectors (Construction, O&G, etc.) from KuzuDB
- `region_focus`: [Malaysia, Singapore, Indonesia]

## Tool Contract
- `run.js` must map every extracted article to at least one Basel III Risk Category (Credit, Market, or Operational).
- Every extraction must include a "Confidence Score" regarding the entity-match.

## Success Criteria
- Articles are cross-referenced against multiple banks if a shared borrower is detected.
- The output format is compatible with the LanceDB vector ingestion pipeline.
- Metadata includes the "Entity ID" found in the Knowledge Tree.