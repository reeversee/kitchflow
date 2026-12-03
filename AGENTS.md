# Agents — roles, constraints and collaboration

Read `CLAUDE.md` first: its non-negotiables bind every agent.

## Roles
| Agent | Role | Write access |
|---|---|---|
| **Claude Code** | Lead developer: implements, tests, documents, commits. | Yes |
| **Codex** | Independent reviewer: architecture, migrations, RLS, auth, concurrency, sync, regressions. | **No** (read-only sandbox) |
| **Owner** | Product decisions, accounts, credentials, deployments, anything with cost or data-loss risk. | — |

## Review workflow (Claude ⇄ Codex)
1. Claude groups a coherent change (e.g. a migration + its RLS tests, an auth flow, the sync engine).
   Trivial changes are not sent for review.
2. Claude runs Codex read-only, e.g.:
   `codex exec --sandbox read-only --skip-git-repo-check --ephemeral -o review.md - < prompt.txt`
   The prompt names the files, the threat model and what to look for, and asks for
   *confirmed* issues with file:line, exploit/failure scenario and minimal fix.
3. Claude evaluates every finding — reproduces it with a test when possible — fixes confirmed
   ones, rejects false positives with a reason, re-runs `npm run check`.
4. Outcomes are summarised in `docs/PROJECT_STATUS.md` (and `docs/DECISIONS.md` when a finding
   changes a design decision).

If Codex is unavailable, Claude performs the review itself and records the limitation.

## Hard constraints for every agent
- No paid services, no credentials in the repo, no `service_role` key in client code.
- No force-push, no history rewrites, no deleting the owner's work, no production migrations
  without a verified backup and explicit owner approval.
- No scope creep into POS/ERP/invoicing/delivery/marketplace/payroll/reservations.
- Never claim something works without having run it. Report failures with their output.
