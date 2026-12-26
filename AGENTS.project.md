# Project notes: RuangDerma (`usecase/donations`)

RuangDerma is a fundraising app, focused like `usecase/event`: **campaigns, donations and payments**. One organization per deployment; campaigns are run by its internal team. Only the team has accounts (Admin and CS); donors give as guests. Scope is fixed by SPEC's "Scope" section (user decision 2026-11-23): do not add CRM-like features (contacts, follow-up, verification, fundraisers, embeds, tracking, imports) unless the user asks.

Read in this order: [docs/donations/HANDOFF.md](docs/donations/HANDOFF.md) (where the work stands), this file, [docs/donations/SPEC.md](docs/donations/SPEC.md), [docs/donations/DESIGN.md](docs/donations/DESIGN.md), [docs/donations/PLAN.md](docs/donations/PLAN.md).

Status (2026-11-23): campaigns, the eight forms, manual-transfer checkout, invoice, settlement, reports and settings are built; the scope was cut the same day (SPEC "Scope"). Next: Duitku (PLAN phase 4). Deploying, activating a service, spending money, or touching production still needs the user's explicit authorization for that step.

## Domain terms

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| campaign | Kampanye | A fundraising page with a form, target, and deadline. Lifecycle `draft`/`review`/`published`/`archived`; `listed` decides discovery. |
| donation | Donasi | One gift, identified by its invoice id. Payment status `pending`/`paid`/`reversed`; trash is separate. |
| CS | CS | A team account with the core role `member`: works the whole donation queue, confirms transfers, reads reports. Not an admin. |
| payment attempt | Percobaan bayar | One try to collect a donation through a provider or manual transfer. |
| money event | Peristiwa uang | An immutable receipt or correction. Status is derived from these, never edited directly. |
| invoice capability | Tautan invoice | The secret token that lets a guest open their own invoice. Distinct from the invoice id. |
| job | Tugas | Durable work (unique-code release, asset cleanup; later reconciliation) run by the plugin's alarm. |

## Local dev credentials (standard)

The shared local dev state (`.wrangler/state`, what `bun run dev` serves) keeps the same accounts the tests use, so any agent and the user can always sign in without resetting:

| Login (WhatsApp number) | Role | Password |
|---|---|---|
| `6281100000001` (`0811-0000-0001`) | admin | `Initial-password-123!` |
| `6281200000002` (`0812-0000-0002`) | CS | `Initial-password-123!` |
| `6281200000003` (`0812-0000-0003`) | CS | `Initial-password-123!` |

Same constants as `tests/helpers.ts` (`bootstrapAdmin`, `PASSWORD`); no new secret. When the shared state is empty, run `bun run seed` (with `bun run dev` running; it asks its questions, `bun run seed -- --help` lists the options, and Enter takes the local defaults, which are the accounts above): it registers the first admin, creates the CS accounts and sample campaigns and guest donations through the API; it refuses to run twice. Never wipe the state: **the user tests in this state**. For browser checks an agent must use its own isolated ephemeral state (own `persistState` path and port, like `vite.ephemeral.ts` did), never the shared one, and never `bun run auth:recover` on shared accounts.

## Rules specific to this project

- **One plugin**, `src/features/donations/`, owning the only `alarm` hook. RPC methods start with `donations`, migrations with `donations_`, tables with `donations_`.
- **Money is an integer in the currency's stored unit** (IDR exponent 0, MYR exponent 2), carried over HTTP as a decimal string, never a float. Never mix currencies in one total.
- **Settlement goes through one function**, for callbacks and manual confirmation alike. A duplicate callback changes nothing; a second real receipt is recorded and flagged.
- **No external call inside a write.** Provider and message calls run outside the lock; their result is applied conditionally afterwards. A send whose outcome is unknown is never retried automatically.
- **No automated messaging** until optional phase 12: no email, WhatsApp gateway or Telegram sends. A CS contacts a donor through the `wa.me` button on the donation's detail; team counts are on Beranda.
- **Payments are manual transfer and Duitku** until optional phase 13 (Flip, iPaymu, Tripay, Midtrans, Remit Cepat, Moota). Duitku follows `usecase/event` (`src/features/event/duitku.ts`); manual transfers are confirmed by hand.
- **External effects need both switches:** the `DONATIONS_EFFECTS_ENABLED` environment flag and the database pause. A restored database never resumes sends by itself.
- **Access is checked in `server.ts`** for every list, detail, count, and export: campaigns, bank accounts and reversals are administrator work (`adminActor`); the donation queue and reports are open to every active team account (`actorOf`). Without a session, 401/403.
- **No DonasiAja migration** (user decision 2026-11-23). Legacy evidence stays outside the repository; never commit donor records, dumps, password hashes, credentials, or private documents.
- **No code from another site** (user decision 2026-12-26, replacing esm.sh). A browser-only package (`write-excel-file`, `uqr`) is a dependency with an exact version, loaded by dynamic `import()` where it is used so the main bundles do not carry it. Turnstile's script, which an administrator turns on, is the only exception.
- **The name is RuangDerma only where people read it** (user decision 2026-12-26). "Donasi" stays the word for a gift. The branch, the plugin, the Worker `donasi`, `DonasiDb`, the buckets, migrations, routes and invoice numbers never change: installed apps depend on them. The session cookie does follow the name (the starter derives it), so `src/project/worker.ts` still accepts `donasi_session`.
- **Only an administrator makes accounts.** Every account sees the donors and may mark a donation paid, so `auth.publicSignup` stays hidden and off (`src/project/settings.overrides.ts`).
- **Release notes:** every release adds a section to `src/project/release-notes.md`.
- **Reference branches:** `usecase/event` for workspace and payment-screen interactions and the Duitku integration; `usecase/infaqlink` and `usecase/qris-bridge` for payments, webhooks, and alarms. Reuse ideas, not their domain tables.
- **Language exception:** `docs/donations/spec-interactive.html` and the prototypes in `docs/donations/prototypes/` are written in Indonesian, as presentation aids for Indonesian-speaking stakeholders (prototype code comments stay English). It is not a source of truth: the English markdown documents are, and they win on any disagreement. Every other doc follows the English rule in AGENTS.md.
- **Handoff:** at the end of every session, or when work stops mid-step, rewrite `docs/donations/HANDOFF.md` (replace it, do not append) in the same commit as the work.
