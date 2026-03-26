---
name: allsight-bank-osint
description: OSINT intelligence gathering on a target bank — extracts personnel, business partners, subsidiaries, M&A activity, and organizational changes from news sources.
when_to_use: Use to build a comprehensive intelligence profile on a specific bank entity.
entrypoint: run.js
---

# Bank OSINT Skill (AllSight)

## Inputs
- `target_bank`: Name of the bank to investigate (e.g. "Maybank", "CIMB", "RHB Bank")
- `start_urls`: Array of news website URLs to begin crawling from
- `max_steps`: Maximum number of crawl actions before stopping
- `delay_ms`: Rate-limiting delay between actions

## Tool Contract
- `run.js` must extract structured intelligence from every relevant article:
  - **Personnel**: Board members, C-suite executives, key hires, departures, appointments
  - **Partners**: Business partners, joint ventures, strategic alliances, counterparties
  - **Subsidiaries**: Owned entities, acquisitions, divestitures, mergers
  - **Events**: Organizational restructuring, regulatory actions, strategic announcements
- Every extraction must include a relevance confidence score (0–1).

## Success Criteria
- Articles are filtered to those genuinely related to the target bank.
- Personnel entries include role/title when available.
- Partner entries distinguish relationship type (JV, supplier, client, acquiree).
- Output is saved as structured JSON in `.data/osint-logs/`.
