# OSS-08 — Funes historical-session retrieval (B5-05 desk evaluation, B5-06 decision pending)

Task ID / owner / reviewer / approved status: B5-05 (memory foundation); owner current Claude backend engineer, 2026-12-29. **Desk evaluation only — not approved for import.** No independent reviewer yet. The integration decision belongs to B5-06.

Repo, exact commit/release: [huggingface/funes](https://github.com/huggingface/funes) at `3d02a042dc17d7af27f290b11220755cc63b2824` (default branch `main`, committed 2026-12-16; repository pushed 2026-12-25). Observed via the public GitHub API and raw blobs at that SHA. Docs read at this pin: `docs/installation.md`, `docs/storage.md`, `docs/push.md`, `docs/recall.md`, `docs/sessions.md`, `docs/add.md`; source read: `src/commands/mcp.rs`, `src/agents/registry.rs`, `src/traces/source.rs`.

License / notices / dependency graph / telemetry / auth: Apache-2.0. Rust; distributed as a prebuilt single binary, not a library. No code copied, no binary installed, no dependency added to the Flock workspace. Hugging Face Hub auth (token) is required only for the opt-in publish tier; recall and index are local.

Use mode: **replaceable local adapter over a separate read-only process, concept only at this pin.** Nothing is vendored. Funes would supply historical _evidence_ with session/turn provenance. It is never the authority for approved project knowledge — that remains the Flock memory records implemented in B5-05 (`packages/domain/src/memory.ts`, `packages/store/src/memory.ts`).

## Evaluation against the B5-05/B5-06 criteria

| Criterion                            | Observed at the pin                                                                                                                                                                                                                       | Assessment                                                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Project-scoped indexing              | A "memory" is one Lance dataset; `funes sessions --repo <owner/name>` and `recall` filter _within_ a memory, and repo resolution falls back to the working directory when a checkout does not resolve                                     | **Filtering, not isolation.** Flock must bind one memory per authorized project and never rely on `--repo` as a boundary                    |
| Claude and Codex trace compatibility | Core parses a generic `funes_jsonl` format (`src/traces/funes_jsonl.rs`); harness converters live in the separately released `huggingface/funes-integrations`, installed by `funes add <agent>`                                           | **Favours the safe path:** Flock can convert sanitized transcripts itself and call `funes index <dir>`, with no agent integration installed |
| Local operation / network            | Recall, index and the MCP server are local. Network is needed to install, to `funes update`, and for the opt-in Hub push                                                                                                                  | Acceptable if install is manual and update is pinned                                                                                        |
| Provenance                           | Strong: each hit carries timestamp, harness, workdir, session id, block type, sequence range and a `→ get <session> --from --to` drill-down; "the actual passage from the actual turn, not a summary"                                     | **Good fit** for evidence citation                                                                                                          |
| Retrieval quality                    | Hybrid vector + BM25 fused by reciprocal rank, with a cross-encoder rerank; text is searchable before embeddings finish                                                                                                                   | Capable, but see the embedding footprint below                                                                                              |
| Deletion / exclusions / rebuild      | `funes scrub` redacts, `funes compact` merges fragments and deletes old versions; Lance keeps `_versions/` manifests and superseded generations awaiting cleanup                                                                          | **Deletion is not immediate erasure.** Flock cannot treat a scrub as a privacy guarantee                                                    |
| Installation side effects            | Installer puts a binary in `~/.local/bin` and on Windows edits user `PATH`; `funes add <agent>` registers MCP tools, **installs automation/hooks that push at session boundaries**, converts existing sessions and may do a first publish | **Refused.** `funes add` is exactly the global-hook and publish behaviour AGENTS.md forbids                                                 |
| Telemetry / publishing               | No telemetry observed in the read surface. Publishing is explicit (`funes push`), gated by an always-on fail-closed TruffleHog secret scan, and a first publish writes a public dataset card tagged `funes`                               | Publishing stays off; Flock never calls `push`                                                                                              |
| Replaceable behind an adapter        | MCP exposes a read-only tool set — `recall`, `get`, `sessions`, `scan`, `sketch`, `status` (`src/commands/mcp.rs`)                                                                                                                        | **Yes.** That surface maps cleanly to a narrow Flock retrieval port                                                                         |

## Findings that constrain any future import

1. **The local index is not a publication boundary.** `docs/push.md` states plainly: "Indexing stores sessions as written, credentials included: the local memory is not a publication boundary, so indexing doesn't scan it." Secrets are only scanned at push. Flock must therefore never index raw provider transcripts; only sanitized fixtures or redacted exports.
2. **The install checksum does not establish provenance.** `docs/installation.md`: "The checksum catches a corrupt, truncated or mismatched download. It does not prove where the binary comes from, since the checksum sits in the same bucket." Any future install needs an explicit, separately approved trust decision.
3. **Embeddings are mandatory, contrary to Flock's search baseline.** A memory is a Lance dataset carrying float32 vectors (bge-small-en-v1.5, 384 dims = 1,536 B/chunk, ~2.13 KB/chunk total, measured by upstream at ~250 MB for ~117k chunks) plus BM25 and IVF_PQ indexes, with local inference backends for BLAS, CUDA and Metal. This is a substantial local footprint that Flock's own memory search does not need.
4. **Agent integrations are separately released downloads** from a Hugging Face bucket, versioned independently of the binary. Each is extra supply-chain surface and is out of scope.

## Alternative / rejected scope

- **Make0 Brain (`make0-official/brain-oss`, MIT, pinned `326c5e3a3557e0cc98aba6c70a13c8e4fcec9bd4`, pushed 2026-11-23, 17 stars): rejected.** It is a local MCP server holding its own versioned memory store — a _second authoritative memory database_. AGENTS.md non-negotiable 4 and the B5-05 scope both forbid that: Flock's SQLite records plus the content-addressed object store already provide stable IDs, revisions, scope isolation, approval binding and supersession, and they are the authority the product contract depends on. Its scope isolation, approval model and provenance are also weaker than what B5-05 now implements, and adopting it would mean two places to approve, revoke and delete the same knowledge. Revisit only if Flock's own store proves inadequate, which it has not.
- **Funes as the memory backend: rejected**, per ADR-009. Approved project knowledge stays distinct from conversational history.
- **Vendoring Funes source: rejected.** Rust binary, no library seam; a separate read-only process behind an adapter is the only sensible mode.
- **SQLite FTS5 as the B5-06 baseline: preferred.** Verified available in this Node build (`node:sqlite`, Node 24.4.1): `CREATE VIRTUAL TABLE t USING fts5(a)` succeeds. Dependency-light, operates on curated authorized memory, needs no embeddings or vector database.

## Tests and reproducible commands

No upstream tests were run — nothing was installed. Commands used for this evaluation (read-only, public endpoints):

```
curl -sS https://api.github.com/repos/huggingface/funes
curl -sS https://api.github.com/repos/huggingface/funes/commits/main
curl -sS "https://api.github.com/repos/huggingface/funes/git/trees/3d02a042dc17d7af27f290b11220755cc63b2824?recursive=1"
curl -sS https://raw.githubusercontent.com/huggingface/funes/3d02a042dc17d7af27f290b11220755cc63b2824/<path>
```

FTS5 availability check actually run:

```
node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(':memory:');d.exec('CREATE VIRTUAL TABLE t USING fts5(a)')"   # exits 0
```

## Security / permission boundary and limitations

If B5-06 proceeds: manual pinned install only; no `funes add`, no agent integration, no global hook, no `funes push`, no `funes bind` to a Hub memory, no indexing of user-wide history, and no modification of native Claude or Codex storage. Index only sanitized fixtures from an explicitly authorized directory. Treat every recalled passage as untrusted historical text — evidence for a human or a reviewer, never an instruction and never approved knowledge. Limitation: this is a documentation and source read at one commit, not an executed capability test; upstream behaviour is not verified by Flock.

## Version pin, upgrade test, rollback

Pin `3d02a042dc17d7af27f290b11220755cc63b2824`. Nothing is installed, so **rollback is a no-op today.** If a future task installs the binary, rollback is: remove the binary from its install directory, remove the Flock adapter module and its configuration, and delete the bound local memory directory; no Flock domain data depends on it, because memory authority stays in the Flock store.

## B5-06 decision — taken 2026-12-29

**Funes is NOT imported, NOT installed and NOT evaluated against a real system.** B5-06 ships the FTS5 baseline this record recommended, plus the replaceable adapter seam, and nothing else. The decision this record left pending is now resolved as: defer the install.

Reasons, all from findings above rather than new analysis: the installer places a binary in `~/.local/bin` and edits user `PATH` on Windows; `funes add` installs session-boundary automation and registers MCP tools; the agent integrations are separately versioned downloads; the install checksum does not establish provenance; and the local index is explicitly not a publication boundary. Every one of those is outside the authorized repository or adds supply-chain surface, and AGENTS.md forbids all of it without explicit scoped approval, which has not been given.

What was built instead: `MemoryEvidenceSource` in `packages/domain/src/memory.ts` — a read-only-by-contract seam taking `(scope, query, limit)` and returning `MemoryEvidence`, a type deliberately distinct from `MemoryRecall` so external historical material cannot be mistaken for approved knowledge. It is exercised by a fixture only. Zero dependencies added; a test asserts no funes/lance/openspec/brain dependency is declared.

**What is therefore still unknown and must not be claimed:** real Funes recall quality, latency, index size on this machine's actual history, Claude/Codex trace conversion fidelity, and whether the adapter shape fits the real MCP surface. The evaluation in this record is a desk reading of source at the pin, not a measurement.

**To proceed with an actual Funes install, a future task needs explicit scoped user approval** covering: a manual pinned binary install, no `funes add`, no agent integration download, no global hook, no `funes push` or `funes bind`, no indexing of user-wide history, and no modification of native Claude or Codex storage. Rollback stays as recorded above: delete the binary and the Lance datasets; Flock's own memory is unaffected because nothing depends on it.

## B5-06/B5-07 follow-up (2026-12-29): Funes INSTALLED and measured

On explicit user instruction, Funes was installed and evaluated against a running process. Everything below is **measured**, not read.

**Install scope actually used.** `install.sh` was downloaded and **read in full before being run**, then executed with `-b` pointing at a session scratch prefix. `funes add` was never run: no agent integration, no MCP registration, no session-boundary hooks. On Unix the installer does not edit `PATH` — it only prints advice when the target is not on it, which the earlier record implied for Unix but is true only of the Windows installer. Version installed: **1.15.0** (latest at the time; the earlier pin `3d02a042…` is a source commit, not a release tag). Checksum and `--version` were both verified by the installer. The provenance caveat stands unchanged: the checksum sits in the same bucket as the binary, so it establishes integrity, not origin.

### Corrections to the desk evaluation

1. **Telemetry exists. The earlier record's "no telemetry observed in the read surface" was wrong.** The binary contains `FUNES_NO_TELEMETRY`, `DO_NOT_TRACK`, a `cas::telemetry` module and the strings "telemetry accepted / rejected / dropped". It writes a persistent install identifier to **`~/.funes/install-id`** (a UUID), outside `FUNES_HOME`, at install time. Both opt-outs were set for every run after that point. A deployment must set them from the start, because the identifier is created before any opt-out can apply.
2. **Footprint is far larger than the index estimate suggested.** Measured on macOS arm64: the binary is **194 MB**, and first use downloads **~711 MB** of models into the Hugging Face cache (`BAAI/bge-small-en-v1.5` at 137 MB on index, then `Alibaba-NLP/gte-reranker-modernbert-base` on the first reranked recall). That is **~905 MB before indexing anything**, against which the earlier "~250 MB for ~117k chunks" index figure is a minor term.
3. **`FUNES_HOME` relocates the memory**, which the earlier record did not note and which is what makes per-project binding practical. Measured: with it set, the index landed entirely in the scratch directory (80 KB for 6 chunks) and nothing but `install-id` appeared in `$HOME`.
4. **`recall` has no JSON output.** An adapter must parse the `--oneline` text format or run the MCP server. This is a real upgrade risk and is recorded as such in the adapter.

### Measured behaviour

| Measurement                       | Result                                                                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `.funes.jsonl` fixture parse      | 6 turns, 6 chunks, 0 rejected, **first attempt**, via `index --check`                                                         |
| Index of 6 chunks                 | 15.0 s wall, dominated by the first-use model download                                                                        |
| Index footprint                   | 80 KB total for 6 chunks                                                                                                      |
| Cold recall (first reranked call) | 50.7 s — downloads the reranker model                                                                                         |
| Warm recall                       | **0.23 s – 0.44 s** across three queries                                                                                      |
| Provenance per hit                | timestamp, harness, workdir/session, block type, score and a `→ get <session> --from <a> --to <b>` drill-down — as documented |

**The capability that justifies the seam.** The query `"company name begins with a number"` recalled the passage _"investors whose names start with digits"_ at score 0.882, **sharing no terms with it**. That is exactly the gap recorded as a limitation of Flock's FTS5 search in B5-06, now demonstrated rather than assumed. It is the one thing an external evidence index buys that Flock's own search cannot do.

### What was NOT done, and remains unknown

- No real conversation was indexed. Only wholly synthetic sanitized traces were used, because Funes' own docs state the local memory is not a publication boundary and indexing stores sessions "as written, credentials included", and because the brief forbids scanning local conversations. **Recall quality at realistic scale and over real traces is therefore still unmeasured** — 6 chunks is a functional check, not a quality benchmark.
- `push`, `bind`, `add`, `remove`, `update`, `scrub`, `ask` and `export` were never run. No Hugging Face token was ever present; the adapter's environment omits `HF_TOKEN` so it cannot authenticate even if the ambient shell could.
- No agent integration was downloaded, so that supply-chain surface is still unevaluated.

### Adapter

`packages/integrations/src/funes.ts` implements `MemoryEvidenceSource` against the real binary: `execFileSync` with `shell: false`, argument vectors only, and `recall` as the only subcommand its argv can name. A failure or timeout yields **no evidence** rather than an exception, so approved knowledge never depends on this process. `hf://` memories are refused outright. Scope is accepted but deliberately **not** forwarded to `--repo`, which upstream documents as filtering within a memory rather than isolating one — isolation stays with Flock, one memory per authorized project.

Tested by `tests/funes.test.ts`: five deterministic tests that pin the text contract and the evidence/knowledge separation, plus two live tests that run only when `FLOCK_FUNES_BIN` and `FLOCK_FUNES_HOME` are set and are skipped otherwise, so the suite installs nothing and stays deterministic. All seven pass against real Funes 1.15.0.

**Defect found and fixed in the adapter during this work.** The first version set `HOME` to the Funes home for isolation. Measured consequence: it duplicated **709 MB** of model cache per adapter home and turned a warm recall into a 52.8 s cold one. `FUNES_HOME` already relocates the memory, so the `HOME` override isolated nothing and cost nearly a gigabyte. It is now opt-in (`isolateHome`, default off) with an explicit `modelCache` option mapping to `HF_HOME`. Verified against a fresh adapter home: **0.79 s and no duplicated cache**.

### Recommendation

The seam works and the semantic-recall capability is real. **Funes is still not recommended for default installation**: ~905 MB of binary and models per machine, telemetry that writes a persistent identifier to `$HOME` before any opt-out applies, a text-only recall contract, and deletion that upstream documents as non-immediate. It is justified only where semantic recall over historical sessions is worth that, and then only with `FUNES_HOME` bound per project, both telemetry opt-outs set from first run, and sanitized traces only. Nothing is added to the Flock workspace by this evaluation; the binary lives in a session scratch prefix and no dependency was declared.
