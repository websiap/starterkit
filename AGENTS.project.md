# Project notes: donations

Fundraising app replacing the DonasiAja WordPress plugin. One organization per deployment; campaigns are run by its internal team. Donors and fundraisers may have accounts.

Read in this order: [docs/donations/HANDOFF.md](docs/donations/HANDOFF.md) (where the work stands), this file, [docs/donations/SPEC.md](docs/donations/SPEC.md), [docs/donations/DESIGN.md](docs/donations/DESIGN.md), [docs/donations/PLAN.md](docs/donations/PLAN.md).

Status: phases 1–2 complete (2026-11-22). Phase 3 authorized by the user (2026-11-22) and run by the free-pi sub-agent with the assistant session as reviewer: each slice is reported before its commit, the assistant reviews and approves autonomously, blockers go to HANDOFF and the end-of-run report. Deploying, activating a service, spending money, or touching production still needs the user's explicit authorization for that step.

## Domain terms

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| campaign | Kampanye | A fundraising page with a form, target, and deadline. Lifecycle `draft`/`review`/`published`/`archived`; `listed` decides discovery. |
| donation | Donasi | One gift, identified by its invoice id. Payment status `pending`/`paid`/`reversed`; trash is separate. |
| party | Pihak | The retained person or organization behind a login. Survives account deletion. |
| staff (CS) | CS | A member given operational access to assigned campaigns and donations. Not an admin. |
| fundraiser | Penggalang | A member enrolled on a campaign with a referral link; earns commission. |
| payment attempt | Percobaan bayar | One try to collect a donation through a provider or manual transfer. |
| money event | Peristiwa uang | An immutable receipt or correction. Status is derived from these, never edited directly. |
| invoice capability | Tautan invoice | The secret token that lets a guest open their own invoice. Distinct from the invoice id. |
| compose task | Tindak lanjut | A prefilled donor message CS opens as a `wa.me` link and marks sent or skipped. Opening the link is not sending. |
| job | Tugas | Durable work (sends, reconciliation, cleanup) run by the plugin's alarm. |

## Local dev credentials (standard)

The shared local dev state (`.wrangler/state`, what `bun run dev` serves) keeps the same accounts the tests use, so any agent and the user can always sign in without resetting:

| Login (WhatsApp number) | Role | Password |
|---|---|---|
| `6281100000001` (`0811-0000-0001`) | admin | `Initial-password-123!` |
| `6281200000002` (`0812-0000-0002`) | member (CS) | `Initial-password-123!` |
| `6281200000003` (`0812-0000-0003`) | member | `Initial-password-123!` |

Same constants as `tests/helpers.ts` (`bootstrapAdmin`, `PASSWORD`); no new secret. When the shared state is empty, run `bun run seed` (with `bun run dev` running; it asks its questions, `bun run seed -- --help` lists the options, and Enter takes the local defaults, which are the accounts above): it registers the first admin, creates the other accounts and sample campaigns and donations through the API; it refuses to run twice. Never wipe the state: **the user tests in this state**. For browser checks an agent must use its own isolated ephemeral state (own `persistState` path and port, like `vite.ephemeral.ts` did), never the shared one, and never `bun run auth:recover` on shared accounts.

## Rules specific to this project

- **One plugin**, `src/features/donations/`, owning the only `alarm` hook. RPC methods start with `donations`, migrations with `donations_`, tables with `donations_`.
- **Money is an integer in the currency's stored unit** (IDR exponent 0, MYR exponent 2), carried over HTTP as a decimal string, never a float. Never mix currencies in one total.
- **Settlement goes through one function**, for callbacks and manual confirmation alike. A duplicate callback changes nothing; a second real receipt is recorded and flagged.
- **No external call inside a write.** Provider and message calls run outside the lock; their result is applied conditionally afterwards. A send whose outcome is unknown is never retried automatically.
- **No automated messaging** until optional phase 12: no email, WhatsApp gateway or Telegram sends. Donor messages are CS tasks opened as `wa.me` compose links and marked sent by hand; team alerts are in-app.
- **Payments are manual transfer and Duitku** until optional phase 13 (Flip, iPaymu, Tripay, Midtrans, Remit Cepat, Moota). Duitku follows `usecase/event` (`src/features/event/duitku.ts`); manual transfers are confirmed by hand.
- **External effects need both switches:** the `DONATIONS_EFFECTS_ENABLED` environment flag and the database pause. A restored database never resumes sends by itself.
- **Access is checked in `server.ts`** for every list, detail, count, and export. A CS member sees only what they are assigned; a record outside the caller's scope answers 404.
- **Legacy evidence** (DonasiAja source and SQL dump) stays outside the repository. Never commit donor records, dumps, password hashes, credentials, or private documents.
- **Browser packages load lazily by dynamic `import()` from esm.sh** with the exact version pinned in the URL (user decision 2026-11-22, correcting the earlier mis-captured record). They are not npm dependencies in `bun.lock`. Applies to `write-excel-file` and the receipt QR alike.
- **Reference branches:** `usecase/event` for workspace and payment-screen interactions and the Duitku integration; `usecase/infaqlink` and `usecase/qris-bridge` for payments, webhooks, and alarms. Reuse ideas, not their domain tables.
- **Language exception:** `docs/donations/spec-interactive.html` and the prototypes in `docs/donations/prototypes/` are written in Indonesian, as presentation aids for Indonesian-speaking stakeholders (prototype code comments stay English). It is not a source of truth: the English markdown documents are, and they win on any disagreement. Every other doc follows the English rule in AGENTS.md.
- **Handoff:** at the end of every session, or when work stops mid-step, rewrite `docs/donations/HANDOFF.md` (replace it, do not append) in the same commit as the work.
