# Fundraising handoff

## Current state

Design/planning only. No application implementation, production mutations, provider test calls, migration, deployment or service activation performed. No commit or push performed.

Reading order:

1. [Approved requirements](SPEC.md)
2. [Approved technical design](DESIGN.md)
3. [Approved implementation plan and phase checklist](PLAN.md)

Requirements/product direction, technical design and implementation plan are approved by the user. Transactional email provider Resend was explicitly selected. Approval covers documents only: do not start application implementation, deployment, service activation or production changes without separate authorization. The next implementation step, once authorized, is phase 0; phase status lives in the plan.

All fundraising documents live in `docs/donations/`, using uppercase filenames to match the other usecase documentation, as requested by the user.

## Evidence and limits

- Legacy source: `/Users/fadlee/Resources/donasiaja/donasiaja`, DonasiAja 2.2.5. Dump: `/Users/fadlee/Resources/donasiaja/tadabbur_wakaf.sql`.
- Source/SQL and read-only browser discovery covered the feature baseline carried into design sections 9–11 and every plan phase. Eight working public form variants; extra admin type 9 has no established rendering branch. Disabled features are not dropped.
- Supplied dump: 27 plugin tables versus 29 current installer tables, missing newer columns, WordPress identities/content/options/media and uploaded binaries. Complete exports and explicit reconciliation are cutover prerequisites.
- Live WordPress was left on the donation dashboard in the main browser task space, with the user's other tab preserved. Do not assume that remains its current page; inspect before interacting. No donation/status/settings/send/import/payout mutations were made. Normal browsing may increment logs/counters.
- Gateways, sends, imports, schedules and payouts were source-inspected, not end-to-end runtime-verified. Event branch was source-inspected as an interaction reference, not visually verified or accepted as a security/reliability implementation.
- A later `git ls-tree` failed because the worktree points to unavailable metadata at `/Users/fadlee/Projects/fullstack-hono-react-cf/.git/worktrees/fullstack-hono-react-cf-main`. No metadata repair or branch change was attempted. Establish actual repository state before implementation; do not treat branch naming as observed current state.
- Earlier detailed discovery/evidence artifacts were session-local (`local://donasiaja-discovery.md`, `donasiaja-admin.md`, `donasiaja-settings.md`, `donasiaja-data-public.md`, `donations-auth-design-evidence.md`, `donations-runtime-design-evidence.md`). They are supplementary, not durable prerequisites; rederive exact details from source when needed. Do not commit donor records, source dumps, hash values, credentials or private documents.

## Key implementation constraints

Domain CS permissions must not grant administrator access or treat every member as staff. Retained financial snapshots survive account deletion. Provider callbacks and manual confirmations share idempotent settlement; real duplicate receipts are not discarded. Unknown messaging outcomes need reconciliation because providers without deduplication cannot guarantee exactly-once delivery. SQL backup alone does not cover R2 or already-executed external effects; restore starts with dispatch disabled outside restored SQL.

## Verification

Documentation-only changes: no application build/typecheck/tests or provider/runtime checks run. Bun documentation check passed: 4 documents, 8 valid relative links, 12 ordered phases, all 9 named integrations present, no TODO/TBD placeholders. This is structural document verification, not feature proof. Each implementation slice must run `bun run check` and `bun run test`, plus its narrow runtime/browser/provider gate. No production cutover is authorized by design approval alone.

Relocation verification passed: all 4 documents are in `docs/donations/`, all 8 relative links resolve, and no obsolete document paths or files remain in the former issue folder.
