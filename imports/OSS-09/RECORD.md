# OSS-09 — OpenSpec versioned specifications (B5-05 desk evaluation, B5-08 decision deferred)

Task ID / owner / reviewer / approved status: B5-05 (memory foundation); owner current Claude backend engineer, 2026-12-29. **Desk evaluation only — not approved for import, and implementation is deferred to B5-08.** No independent reviewer yet.

Repo, exact commit/release: [Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec) at `b5f9e26000d9bc2cae471274a7a06eb5e903e44a` (default branch `main`, committed 2026-12-28). Published as the npm package `@fission-ai/openspec`. Read at this pin: `README.md`, top-level tree, `schemas/spec-driven/`.

License / notices / dependency graph / telemetry / auth: MIT. TypeScript, Node CLI. No code copied, no dependency added to the Flock workspace, nothing installed. No auth required for local use.

Use mode: **concept only at this pin.** What is worth borrowing is the _shape_ of the lifecycle, not the tool: a proposed change and an accepted specification are different artifacts in different places, and archiving a change promotes its content into the accepted set.

## How it would connect to Flock project memory

| OpenSpec concept                    | Flock equivalent already implemented in B5-05                              | Note                                             |
| ----------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------ |
| `openspec/changes/<id>/proposal.md` | a memory revision at status `candidate`                                    | proposal is not accepted knowledge               |
| `openspec/specs/` (accepted)        | a memory revision at status `approved`, bound to its exact revision digest | approval binds to content, not to the entry      |
| `/openspec-archive-change`          | `supersede`, with `superseded_by` recorded                                 | the superseded revision leaves current knowledge |
| `design.md` rationale               | a `user_decision` or `rule` memory with its sources                        | authority ranking already distinguishes these    |
| `tasks.md` checklist                | **nothing — deliberately**                                                 | see the boundary below                           |

The accepted specification must stay distinct from a proposed change; B5-05's candidate/approved split and revision-bound approval already express that, so B5-08 can map specification artifacts onto memory records and artifact revisions without inventing a parallel lifecycle.

## Boundary and rejected scope

- **Not a second task scheduler.** OpenSpec writes a `tasks.md` implementation checklist per change. Flock's `TASKS.md` and its domain plan/task graph (`packages/domain/src/plan.ts`) are the single execution queue, per AGENTS.md non-negotiable 3. Importing OpenSpec's task layer would duplicate domain state and is refused.
- **Not a second source of truth.** Its artifacts are Markdown files in the repository. Flock keeps structured records canonical with Markdown as a derived projection; two independently editable copies of the same knowledge is exactly the conflict B5-05 was built to avoid.
- **No mandatory planning overhead.** A trivial bug fix must not require a full proposal; any adoption needs a lightweight contract path, as `Docs/engineering/OPEN-SOURCE-INTEGRATION.md` already requires.
- Its slash commands and agent instruction files are an agent-configuration surface; installing them would touch provider configuration and is out of scope.

## Tests and reproducible commands

No upstream tests run; nothing installed. Commands used (read-only, public endpoints):

```
curl -sS https://api.github.com/repos/Fission-AI/OpenSpec
curl -sS https://api.github.com/repos/Fission-AI/OpenSpec/commits/main
curl -sS "https://api.github.com/repos/Fission-AI/OpenSpec/contents/schemas?ref=b5f9e26000d9bc2cae471274a7a06eb5e903e44a"
curl -sS https://raw.githubusercontent.com/Fission-AI/OpenSpec/b5f9e26000d9bc2cae471274a7a06eb5e903e44a/README.md
```

## Security / permission boundary and limitations

Nothing executed, so no observed runtime behaviour is claimed. If B5-08 adopts anything, it should be the artifact schema shape under a Flock-owned data model, not the CLI's repository layout or its agent integration. Limitation: this is a README and tree read at one commit; the schema under `schemas/spec-driven/` was listed but not analysed field by field, which B5-08 must do before any mapping is frozen.

## Version pin, upgrade test, rollback

Pin `b5f9e26000d9bc2cae471274a7a06eb5e903e44a`. Nothing installed; rollback is a no-op. The canonical specification data model and its authorization policy remain owned by Flock in every scenario.
