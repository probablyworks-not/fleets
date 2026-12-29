# Risk register (not bug log)
| Risk | Severity | Mitigation | Work order |
| --- | --- | --- | --- |
| T3 Labs unstable or no supported seam | High | pin, spike, alternate scheduler, record maintenance ADR | B0-03..09 |
| Subscription auth/usage unavailable | High | supported native auth only; report capability gap and user decision; no billing workaround | B0-04,B2-08 |
| Wrong project/checkout or stale app | High | canonical identity, build fingerprint, no inherited thread authority, verifier exact candidate | B1-03,B3-01 |
| Duplicate side effect after crash | High | action intent, unique key, reconcile before retry, fencing; uncertainty blocks | B2-03,09 |
| Writer edits protected tests/config | High | protected verifier boundary, hash baseline, fail closed, separate policy | B3-03..05 |
| Two writers or conflicting shared API | High | approved disjoint scopes, leases and serial merge, integration tests | B2-04,B5-03 |
| Score produces false confidence | High | mandatory current gate separate, missing/stale score no credit | B3-06 |
| Unapproved tool use/secret leak | High | scope, redact, native permissions, local/no external publish, sandbox | B2-03,B4-05 |
| Context/memory leaks or stale instruction | High | source and project scope, approval, expiry, injection resistance | B5-05..07 |
| Scope creep / too many agents | Medium | minimal team, PRD exclusion and contract revision, compare baseline | B2-06,B5-01 |
| Unreliable UI/design comparison | Medium | exact artifact version, human UX review, actual browser assertions | B6-01..03 |
| Unclear licensing/telemetry | High | source pins/notice/dependency audit, no proprietary assets | B0-03,08 |
| Overhead vs single agent | Medium | matched pilot and cost/quality metrics | B5-09,10 |
| Large data batch mistaken complete | High | pilot one, separate item state counts, resume & source fixture | B5-01,B6-04 |
| Documents drift across engines | Medium | exact instruction and skill mirror check; same task/session record; docs status check | B1-01,B4-02 |
