# Vault Context

The vault is the persistent memory system for AllSight.

## Folder Semantics

- `vault/banks/<bank-slug>` stores bank-specific supervisory memory.
- `borrowers` contains borrower dossiers.
- `sectors` contains sector summaries.
- `alerts` contains generated supervisory alerts.
- `vault/macro` stores cross-bank and system-wide context.

## Local Rules

- Treat markdown frontmatter as structured facts and the markdown body as analyst-readable memory.
- Prefer facts already stored in the vault over inferred assumptions.
- Do not invent banks, borrowers, sectors, or alerts that are not present in the folder hierarchy.