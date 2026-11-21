# Fundraising handoff

## Current state

Documents only, on branch `usecase/donations` (worktree `fullstack-hono-react-cf-donations`). The branch is `main` plus the donations documents; `init-project` has not been run and no application code exists. Nothing on this branch is pushed yet.

Requirements, technical design and implementation plan are approved by the user; Resend is the selected email provider. Approval covers documents only: implementation, deployment, service activation and production changes each need separate authorization.

Reading order:

1. This file
2. [Project notes](../../AGENTS.project.md): domain terms and project rules
3. [Requirements](SPEC.md)
4. [Technical design](DESIGN.md)
5. [Implementation plan and phase checklist](PLAN.md): step status lives there
6. [Interactive spec](spec-interactive.html): visual companion (diagrams, state machines, permission matrix, UI mockups). A presentation aid only — the markdown documents remain the source of truth.

## Next

Phase 0 of the plan, once implementation is authorized. Its first steps: rebuild the feature inventory into `INVENTORY.md`, then read `usecase/infaqlink` and `usecase/qris-bridge` (alarm scheduling, webhooks, encrypted provider settings) before the job-core proof.

Decisions to confirm during phase 0, recorded as proposed defaults in the design: currency exponents (IDR 0, MYR 2) and the campaign lifecycle/visibility split mapped from legacy `publish_status`.

## Good to know

- Legacy evidence lives outside the repository: DonasiAja 2.2.5 source and a plugin SQL dump in the user's local `Resources/donasiaja/` folder (path in SPEC.md; it differs per computer). The dump has 27 of 29 plugin tables, no WordPress users/content/media and no uploads: complete exports are a cutover prerequisite.
- The detailed discovery notes of the first session were session-local and are gone. Rederive details from the legacy source; do not rely on them.
- Source and SQL were inspected statically and the live site was browsed read-only. Gateways, sends, imports, schedules and payouts were never exercised end to end. `usecase/event` was read as an interaction reference only.
- Never commit donor records, source dumps, password hashes, credentials or private documents.

## Key implementation constraints

Domain CS permissions never grant administrator access or treat every member as staff. Financial snapshots survive account deletion. Provider callbacks and manual confirmations share one idempotent settlement; real duplicate receipts are kept, not discarded. Ambiguous message sends stop for reconciliation instead of being resent. SQL backup does not cover R2 or external effects already sent; a restore starts with dispatch disabled by a flag outside the restored SQL.

## Verification

Documentation only: no build, typecheck, tests or provider calls have run on this branch. Every implementation slice runs `bun run check` and `bun run test`, plus the runtime, browser or provider gate its phase names.
