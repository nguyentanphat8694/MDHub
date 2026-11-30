# Project Agent Instructions

## Specs are the source of truth
- Specs live in `docs/specs/`. In every new session, start at `docs/specs/INDEX.md`, then read `docs/specs/conventions.md` and only the folder of the feature you are working on (`docs/specs/features/<key>/`).
- Retrieve exact external sections instead of reading unrelated files:
  - Section lookup: `python3 .agents/skills/feature-spec-docs/scripts/specs.py --root docs/specs show AUTH-R1 AUTH-API1 ENT-USER`
  - Feature outline: `python3 .agents/skills/feature-spec-docs/scripts/specs.py --root docs/specs show AUTH`
  - Keyword / route search: `python3 .agents/skills/feature-spec-docs/scripts/specs.py --root docs/specs find "search text"`
  - Readiness & context packet for coding: `python3 .agents/skills/feature-spec-docs/scripts/specs.py --root docs/specs handoff AUTH`
- Implement exactly what the approved spec and `impl.md` describe. If code and spec conflict, or if behavior is missing or ambiguous, stop and ask — do not improvise.
- Never change product behavior without updating `docs/specs/` first (using the `feature-spec-docs` skill). Before editing a feature run:
  - `python3 .agents/skills/feature-spec-docs/scripts/specs.py --root docs/specs impact KEY`
  and reconcile every dependent feature and `impl.md`.
- Cite requirement and acceptance IDs (e.g. `AUTH-R3`, `AUTH-AC3`, `ORG-R7`, `ORG-AC7`) in test names and commit messages.
- After any edit under `docs/specs/`, run:
  `python3 .agents/skills/feature-spec-docs/scripts/specs.py --root docs/specs index --write && python3 .agents/skills/feature-spec-docs/scripts/specs.py --root docs/specs lint --strict`
