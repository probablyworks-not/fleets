---
name: backend
description: TypeScript backend and domain development. Use for new service, persistence, CLI, API contracts and schema changes.
---

# Backend

Read TASKS and ARCHITECTURE/DATA-MODEL/API-CONTRACT. Verify B0 decisions and actual package scripts. Keep domain pure and inject repository/clock/runtime ports; validate inputs at boundary, stable typed errors; transactionally record domain events. No SDK or transport imports in domain. Every schema change migration + forward/restore tests; parameterize SQL. Tests cover happy path, invalid state/stale revision, permission and crash. Run declared lint/typecheck/unit/integration, record outcomes. Keep small focused modules; split on responsibility, not arbitrary line count. Update task/changelog and docs. Do not choose FastAPI/Python simply because original template used it.
