# Source and precedence register
Current user direction: backend first, no final UI implementation yet; Claude and Codex use same instructions, tasks, documentation, bug tracking, shared skills; explicit reuse plan. Latest aligned copies included in Docs; preserved historical sources are context, not current executable mandates.
| Source | Contribution / use |
| --- | --- |
| Flock/Yash Prd.rtfd/TXT.rtf and Agent Workflow - Understanding PRD.rtf | User observation and original feature/bug/design workflow, context reset, project priority, feedback/capture, tool/QA and memory needs; product brief |
| Flock/Diagram and all.txt | Conductor routing and different team sizes; feature PRD→design/engineering/QA, lightweight bugs/animation |
| Docs/Pods complete product PRD/Pods complete product PRD.md | latest aligned full PRD, gates, context and memory, documented proposed decisions |
| Docs/Open-Source-Execution-Plan.md; Docs/design/Pods-Claude-Design-Handoff/Pods-CTO-Execution-Blueprint.md | initial source research, source-level modules and spike, revised T3/scheduler decision |
| Docs/Multi-agent harness critique, conductor design and build plan/...md | original critique; direct SDK recommendation historical alternative, tests and learning feedback |
| Docs/Pods-Core-Features-and-Implementation.md and V3 preview | workbench, score and evidence state machine; not actual runtime |
| Existing Flock/Analysis/*Engineering-Atlas.html and Cross-Project-Problem-Review.html | historical project evidence; used prior summaries and Problem-Evidence-Register rather than rereading all raw transcript turns; not copied into scaffold |
| CC token observer Docs/Problem-Evidence-Register.md, reports/Task registries, cross-project reports | historical Upstarts P01–P18, prior pilot baseline; no modification to observer |
| User claude-code-template root docs + .claude/skills | adopted role/task/bug/changelog and verify-before-done discipline; replaced Python assumptions with TS backend and mirrored skills |
| Official upstream docs: T3 user guide/workflows, Codex SDK, OpenWorkflow, Funes README/add docs, Claw verification | checked public docs to confirm candidate capabilities in current planning; no pinned build or live tests. URLs in OPEN-SOURCE-INTEGRATION.md |
Precedence: explicit latest user scope + approved ADR/contract > PRODUCT and current engineering roadmap > updated PRD/open-source plan/CTO > prior critique and historical analysis. Preserve originals on copy; not all source documents/transcripts are included for privacy and size. Exact source license/commit/runtime capabilities remain B0 tasks.

- B0 source-level audit records: imports/OSS-01/RECORD.md (T3 v0.1.18); imports/OSS-04/RECORD.md (Friday); imports/OSS-05/RECORD.md (Claw). Pinned revisions and license verified, no code copied. Native preflight blocked; see spike/providers/B0-04.md.
