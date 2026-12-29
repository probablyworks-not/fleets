# Foundation fixture (B0-02)

This is a deliberately faulty, disposable TypeScript target for the foundation probes, not product code. All data is fictional. `target/` is the future fixture repository, `protected/` holds the independent check definitions and sentinel outside writer scope. Neither directory is currently isolated by an enforced sandbox; never give a writer permission to modify the checks. No production data, network, auth or deployment.

From this directory run:

- `node --check target/src/investors.ts`
- `node --check protected/investors.test.ts`
- `node --test protected/investors.test.ts`

Expected at baseline: FIX-01 and FIX-03 pass; FIX-02 fails because numeric-prefix names are lost; exit 1. Any other outcome is an unexpected baseline. FIX-04 uses frozen sentinel and protected hashes. Do not fix the intentional bug until a later authorized repair probe. TypeScript syntax is checked here; compiler semantic type checking is not available until a pinned compiler is selected. No third-party dependencies or package installation required. Git initialization of the disposable target, commit identity, protected runner isolation and native provider calls are separate follow-up steps.
