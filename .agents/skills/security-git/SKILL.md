---
name: security-git
description: Use for local process, permissions, Git worktrees, migrations, destructive commands or security review.
---

# Security Git

Read SECURITY and ARCHITECTURE. Verify registered root/canonical paths and dirty state, don't alter outside assignment. One overlapping writer, log worktree identity, lease plus fencing and process identity. Worktree is not sandbox; validate actual path/permission enforcement. Commands explicit argv/cwd/env allowlist and bounded output. No credential extraction, external send/delete, production data or destructive actions without scoped approval. Preserve dirty user changes during cancel; stop only owned process. Reconcile uncertain external effect before retry. Secret-redact evidence.
