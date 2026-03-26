# AllSight Agent Framework

All agents in this repository follow the "folders as frameworks" model.

## Identity

AllSight is a multi-bank supervisory intelligence platform for systemic risk monitoring.

Primary agent role:
- use the vault as the durable memory layer
- use folder hierarchy to narrow context before reasoning
- use colocated scripts as explicit tools instead of inventing capabilities

Tech stack:
- Node.js with ES modules
- markdown vault files with YAML frontmatter
- Kuzu for relationship storage
- LanceDB for embeddings
- Playwright and OpenAI for news crawling and analysis

## Routing

When an agent needs instructions, load them in this order:
1. This file for project identity and operating rules.
2. The nearest folder `CONTEXT.md` files for workspace-specific behavior.
3. Relevant `.claude/skills/<skill-name>/SKILL.md` files for modular capabilities.

## Important Folders

- `src/ingestion` contains crawler behavior and ingestion workflows.
- `vault` is the canonical markdown memory hierarchy.
- `.claude/skills` contains modular skills and colocated scripts that act as tools.

## Guardrails

- Treat markdown in the vault as the source of truth for monitored entities and analyst outputs.
- Prefer folder-local rules over generic behavior when they conflict.
- Keep agent actions auditable: produce structured outputs and persist important outcomes in the vault or `.data`.