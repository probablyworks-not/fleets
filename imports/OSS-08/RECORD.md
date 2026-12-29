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
