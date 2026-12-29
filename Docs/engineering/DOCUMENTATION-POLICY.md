# Documentation enforcement and automation plan
Documentation is part of completion, but do not add global hooks in planning. AGENTS.md and CLAUDE.md byte-identical; all mirrored skill files byte-identical. Human readable task/bug/changelog/session records tracked in Git. Artifact refs and evidence digests for private local data only; do not commit transcripts/secrets. Runtime product Sesh records are domain data, not the engineering TASKS tracker.

## Enforce by stages
- Now: human/agent checklist before start and handoff. Task status and scope, owner, evidence; record actual bugs/decisions. Preserve files; no fake done. Inspect version diff for both instructions.
- B1-01: add project-local verification scripts and tests (not yet created) for equality, skill mirror, task ID/dependency validity, stable document references, lints/test commands. Fail closed on inconsistent instruction files. Set package scripts and README when actual toolchain chosen.
- B4-02: implement backend-generated run summary proposal from events, state and evidence. Do not auto-modify approved docs or memory; validate linked task IDs, results and source digests. Human/agent reviews draft and commits documentation in same scoped change. Record skipped docs with explicit reason.
- Once scripts proven, optional repo-local pre-commit / CI checks require explicit approval; never install Claude/Codex global hooks, never edit existing observer or transcripts. Hooks are defense-in-depth, not authority. Critical invariants in domain and independent verifier, not agent instruction files or stop hooks.
- Later: stale-doc detection with dependency links and version revision, source import audits, protected rule changes and replay. No autonomous edits to policy, test or approvals.

## Record rules and review
Task log: ID and state + actual receipts. Bug log open/investigating/resolved: expected/actual/repro, root cause, fix, regression evidence. Changelog categories and breaking contract changes. Session checkpoint every meaningful task/handoff/failure/save, not large token-by-token narrative. ADR only significant architectural decisions; replace by supersession, do not erase. Memory candidate and approval/source/expiry. Reviewer checks exact candidate and docs. Regular project review inspect backlog/status and measured gates; avoid redundant copy or inventing progress.
