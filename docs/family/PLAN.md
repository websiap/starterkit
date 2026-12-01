# Rumah Kita: plan

The spec is [SPEC.md](SPEC.md). Each phase ends with `bun run check`, `bun run test`, and a browser check with the
local account; a phase is done when its acceptance list passes. Mark steps `[x]` as they land and add a line to the
log at the end.

## Phase 0: spec and prototype

- [x] 0.1 Study seruma.app, ahluna.app, rumiq.id (behaviour only).
- [x] 0.2 Branch `usecase/family`, `init-project family --app-name "Rumah Kita"`.
- [x] 0.3 `SPEC.md`, this plan, `HANDOFF.md`, `AGENTS.project.md`.
- [x] 0.4 Interactive prototype `docs/family/prototype/index.html` (sample data, no backend).
- [ ] 0.5 User answers the open questions in SPEC 10; update spec and prototype.

## Phase 1: core (`family` plugin)

- [ ] 1.1 Project config: `login: 'email'`, `areas: 'combined'`, `disabled: ['home', 'notes']`, `mobileNav`.
      Email column migration (`family_0001_email`, after `auth`), `testing.ts` helpers for email accounts.
- [ ] 1.2 Tables: `family_families`, `family_members`, `family_invites`, `family_modules`, `family_activity`.
      `access.ts`: `familyOf`, `assertOwner`, `assertCanWrite`, `assertModule`.
- [ ] 1.3 Mulai flow (create / join), invitations (create, revoke, `/gabung/<token>`, WhatsApp share), leave,
      remove, transfer ownership, member limit.
- [ ] 1.4 Self-service account deletion with the owner rules; `userDeleted` for R2.
- [ ] 1.5 Plan state and trial lock (402) with tests for each state.
- [ ] 1.6 R2 `FILES` binding; authenticated file route; payment claims (owner), Pembayaran (operator), settings.
- [ ] 1.7 Beranda shell (cards filled by later phases), Quick add sheet shell, Aktivitas.
- [ ] 1.8 Landing page `/` with pricing (own copy).

Acceptance: two families on one database never see each other's data (tests for every route of the plugin);
a locked family can read and export but not write; a claim approved by the operator unlocks the family.

## Phase 2: `money`

- [ ] 2.1 Wallets, categories (seed list), entries, transfers, balances.
- [ ] 2.2 Budgets with 80%/100% state; Beranda card.
- [ ] 2.3 Recurring bills, "Bayar", overdue; jobs for reminders (in-app first).
- [ ] 2.4 Debts with installment calculator (flat, annuity, murabahah); savings goals; assets; net worth.
- [ ] 2.5 Reports (6-month cash flow, by category, by member, budget vs actual); CSV export.
- [ ] 2.6 Receipt photo on an entry (R2).

## Phase 3: `house`

- [ ] 3.1 Chores with repeat rules and "Adil" view.
- [ ] 3.2 Shopping list → one expense in `money`.
- [ ] 3.3 Recipes (seed ~10, own text), meal plan, ingredients → shopping list.
- [ ] 3.4 Kitchen stock (minimum, expiry), inventory with warranty, maintenance, emergency numbers.

## Phase 4: `agenda` and `couple`

- [ ] 4.1 Calendar events, special dates, read-only items from other modules, conflict hint.
- [ ] 4.2 Conversation card decks (own prompts), quality time, journal.

## Phase 5: notifications and live updates

- [ ] 5.1 `family` alarm and `family_jobs` runner (the only alarm owner).
- [ ] 5.2 Web Push (VAPID secrets in `.dev.vars.example`, `wrangler.jsonc` `secrets.required`,
      `src/project/env.d.ts`), per-member kinds, in-app bell.
- [ ] 5.3 Hibernating WebSocket per family; `afterWrite` sends module names only.
- [ ] 5.4 Service worker for the shell and push (no API caching).

## Phase 6: `worship`

- [ ] 6.1 Bundled city list, `adhan` with Kemenag parameters, Beranda countdown.
- [ ] 6.2 Hijri date and sunnah fasting days.
- [ ] 6.3 Child profiles, memorisation per surah, mutaba'ah, zakat calculators.

## Phase 7: release

- [ ] 7.1 Privacy policy and terms pages (own text), account deletion page.
- [ ] 7.2 Backup/restore check with real-size sample data.
- [ ] 7.3 First tag `family/v0.1.0` (on request).

## Later (not scheduled)

- Automatic QRIS confirmation through `usecase/qris-bridge`.
- Email sending (password reset, payment approved) with Cloudflare Email Sending.
- Receipt OCR and an assistant that proposes changes for approval (Workers AI or Claude).
- Play Store TWA.

## Log

- 2026-12-02: phase 0 (research, spec, plan, prototype).
