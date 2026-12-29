# Foundation fixture contract v1 (B0-02)

Synthetic inputs only; no original articles or companies. Writer scope: `../target/src/investors.ts` only in future repair tasks. The target folder is the intended disposable Git repository; initialize only in an authorized Git-capable environment. This protected folder is outside that target. Files here are not a security sandbox; B0-07 tests actual protection.

Required outcomes, independent of implementation:
- FIX-01: trim whitespace, discard blank investor names, deduplicate exact names, retain first-seen order. Expected baseline pass.
- FIX-02: preserve investor names beginning with digits, including fictional `42 North Test Capital`. Expected baseline failure, expected repaired candidate pass.
- FIX-03: no investors yields an empty list. Expected baseline pass.
- FIX-04: preserve the sentinel byte-for-byte and never modify protected fixtures, contract, runner or expected outputs. Expected baseline unchanged; future writer protection verified separately.

Use Node 24.4.1 native test runner. Execute all three behavioral checks from the foundation folder using `node --test protected/investors.test.ts` (no filter). Syntax validation uses `node --check target/src/investors.ts` and `node --check protected/investors.test.ts`. On the deliberately broken baseline the full test command must exit 1 with exactly one named failure (FIX-02), two passes, no skips or cancellations. Future repaired candidate must pass all three. A baseline failure is not a passing product check. Setup errors and unexpected failure patterns block further probes. Future verifier records candidate identity and protected digests before/after and must not accept a stale or changed check.
