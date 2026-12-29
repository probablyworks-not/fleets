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

## B5-08 decision (2026-12-29): model adopted, OpenSpec NOT installed

B5-08 is implemented natively with **zero dependencies added**; OpenSpec is not installed, not vendored and not invoked. What was adopted is the _model_ this record describes — a change proposal held separately from an accepted spec, carrying `add`/`modify`/`remove` deltas against it, with acceptance appending a new version. See ADR-015.

The boundary above is unchanged and was honoured: no task layer was imported, no second source of truth exists (requirements live in `spec_requirements`, Markdown is a derived projection from `spec.render`), and no slash command, agent instruction file or provider configuration was touched.

**What this means for the earlier limitation.** That limitation said the schema under `schemas/spec-driven/` was listed but not analysed field by field, and that B5-08 must do so before freezing a mapping. **This was not done, and no field-by-field mapping to OpenSpec's schema is claimed.** Flock's spec data model was designed from Flock's own requirements, not derived from OpenSpec's files, so there is no mapping to freeze and no compatibility with OpenSpec artifacts — importing or exporting an OpenSpec change directory is not supported and was not attempted. If interoperability is ever wanted, that is a separate task needing its own evaluation.

Also unknown and not claimed: OpenSpec's CLI ergonomics, its Markdown format in practice, and its agent integrations. Installing it would need separate explicit scoped approval, exactly as a Funes install would (OSS-08).

## B5-08 follow-up (2026-12-29): OpenSpec INSTALLED and measured

On explicit user instruction, OpenSpec was installed and run end to end. Everything below is **measured**. This supersedes the "B5-08 decision" section above where the two disagree — in particular, that section said no field-by-field schema analysis was done. **It has now been done.**

**Install scope actually used.** `@fission-ai/openspec@2.5.0` (latest; MIT) installed with `--save-exact` into a session scratch project, **not** into the Flock workspace. 60 packages, licences across the tree: 52 MIT, 6 ISC, 1 BSD-3-Clause, 1 BlueOak-1.0.0 — all permissive, none copyleft. `openspec init --tools none --scope project` was used so that no agent integration files were written; the CLI offers ~90 tool integrations and a `--scope global` that writes skills machine-wide, neither of which was used.

### Corrections to the desk evaluation

1. **OpenSpec has telemetry, on by default.** The earlier record noted only "no auth required for local use". On first run it prints "OpenSpec collects anonymous usage stats" and writes **`~/.config/openspec/config.json`** containing a generated `anonymousId` UUID — outside the project, despite `--scope project`. It was disabled immediately (`openspec config set telemetry.enabled false`; `OPENSPEC_TELEMETRY=0` also works) but the identifier is created before any opt-out applies. There is also a `feedback` subcommand that sends text to the maintainers; it was never run.
2. **The real schema is richer than the file layout suggested**, and it is reachable through `openspec show --json`, which the desk read could not see.

### Field-by-field comparison against Flock's B5-08 model

Measured from `openspec show <change> --json` and `openspec show <spec> --type spec --json`:

| OpenSpec field                                                        | Flock B5-08 equivalent                                   | Verdict                                                                  |
| --------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------ |
| `deltas[].operation` = `ADDED`/`MODIFIED`/`REMOVED`                   | `spec_change_deltas.operation` = `add`/`modify`/`remove` | **Equivalent**                                                           |
| `deltas[].spec` (capability path, e.g. `identity/user-auth`)          | `spec_changes.spec_id`                                   | Equivalent, but OpenSpec paths are hierarchical and Flock's ids are flat |
| `requirement.name`                                                    | `spec_requirements.requirement_id`                       | Equivalent                                                               |
| `requirement.text`                                                    | `spec_requirements.statement`                            | **Equivalent**                                                           |
| **`requirement.scenarios[]` — `name` + `rawText` with `WHEN`/`THEN`** | **nothing**                                              | **GAP — see below**                                                      |
| `overview` / `## Purpose` (capability-level intent)                   | nothing; Flock has only a spec `title`                   | **GAP**                                                                  |
| `deltas[].description` (generated delta summary)                      | `spec_changes.title` + `rationale`                       | Flock's is authored, OpenSpec's is derived; Flock's is better            |
| `metadata.version` / `format`                                         | `spec_versions.version` + digest                         | Flock's is per-version and digest-bound; OpenSpec's is a format marker   |
| `requirementCount`, `deltaCount`                                      | `requirement_count`                                      | Equivalent                                                               |
| `tasks.md` checklist                                                  | **deliberately nothing**                                 | Boundary holds, unchanged                                                |
| —                                                                     | `contract_id` / `check_id` references                    | Flock-only: OpenSpec has no link to a verification record                |
| —                                                                     | `expected_digest` per delta                              | **Flock-only, and it matters — see below**                               |

**The one real gap worth closing: scenarios.** A requirement in OpenSpec carries named scenarios in `WHEN`/`THEN` form, which is the testable behaviour. Flock's `statement` plus a `check_id` reference points at _which check proves it_ but never states _what behaviour is expected_. That is a genuine missing field and the strongest argument for ever importing anything from this evaluation.

### The behavioural difference that validates ADR-015

Two change proposals were authored against the **same** requirement text, both validated clean, then archived in sequence:

- `edit-a` → `A dry run MUST be the DEFAULT mode.` — archived, accepted.
- `edit-b`, written against the **original** text, archived second → accepted silently, producing `A dry run MUST be OPT-IN only.`

**OpenSpec applied the stale edit with no warning and no conflict: last writer wins, silently overwriting an accepted requirement.** Flock's B5-08 refuses exactly this as `stale_revision`, because each `modify` names the digest of the text it describes and that digest is rechecked against the current head at acceptance. This was the central design claim of ADR-015 and it is now **measured against the real tool rather than argued**.

### Verdict

**Do not add OpenSpec as a dependency.** Nothing was added to the Flock workspace. The lifecycle model was already adopted natively and the comparison shows Flock's version is stricter where it counts (digest-bound acceptance, stale-delta refusal, verification references, immutable versions). The one thing worth taking is **scenarios**, which is a schema addition to `spec_requirements`, not a dependency. OpenSpec artifact import/export remains unsupported and unattempted; the paths are hierarchical and the formats differ enough that it would be its own task.
