# Rumah Kita: plan

The spec is [SPEC.md](SPEC.md). Each phase ends with `bun run check`, `bun run test`, and a browser check with the
local account; a phase is done when its acceptance list passes. Mark steps `[x]` as they land and add a line to the
log at the end.

## Phase 0: spec and prototype

- [x] 0.1 Study seruma.app, ahluna.app, rumiq.id (behaviour only).
- [x] 0.2 Branch `usecase/family`, `init-project family --app-name "Rumah Kita"`.
- [x] 0.3 `SPEC.md`, this plan, `HANDOFF.md`, `AGENTS.project.md`.
- [x] 0.4 Interactive prototype `docs/family/prototype/index.html` (sample data, no backend).
- [x] 0.5 Switch to self-hosted: one deployment per family; no trial, price, payment, or operator.
- [ ] 0.6 User answers the open questions in SPEC 9; update spec and prototype.

## Phase 1: core (`family` plugin)

- [ ] 1.1 Project config: `areas: 'combined'`, `disabled: ['home', 'notes']`, `mobileNav`, `roleLabels`.
- [ ] 1.2 Family settings (name, timezone, module switches); per-member module preferences; module guard helper.
- [ ] 1.3 R2 `FILES` binding, authenticated file route, browser-side image resize.
- [ ] 1.4 Realtime (SPEC 4.2): `/api/family/live`, `fetch`/`init`/`afterWrite` hooks, session re-check, client
      socket with backoff and query invalidation, reconnect indicator, toast for others' changes. Tests modelled on
      catatbareng's `expenses-realtime.test.ts`.
- [ ] 1.5 Beranda shell (cards filled by later phases), Quick add sheet shell, Aktivitas.
- [ ] 1.6 Public `/` page.
- [ ] 1.7 Invitation links (SPEC 3.1): `family_invites`, admin create/list/revoke, `/gabung/<token>`, `familyJoin`
      in one transaction, attempt limits, WhatsApp share. Tests: single use under two concurrent joins, expiry,
      revoke, taken username keeps the link, signed-in visitor, one message for every invalid case.
- [ ] 1.8 `src/project/installer.json`.

Acceptance: a turned-off module answers 404 and disappears from the menu and Beranda; its data is back when it is
turned on again. A change in one browser shows in a second browser (other account) within 2 s without a
refresh; a socket whose session expired is closed with 4001; no record content ever goes over the socket.

Every later phase repeats the realtime check for its own screens (two browsers, no refresh).

## Phase 2: `money`

- [ ] 2.1 Wallets (shared and personal), categories (seed list), entries, transfers, balances.
- [ ] 2.2 Budgets with 80%/100% state; Beranda card.
- [ ] 2.3 Recurring bills, "Bayar", overdue; reminder jobs (in-app first).
- [ ] 2.4 Debts with installment calculator (flat, annuity, murabahah); savings goals; assets; net worth.
- [ ] 2.5 Reports (6-month cash flow, by category, by member, budget vs actual); CSV export.
- [ ] 2.6 Receipt photo on an entry.

## Phase 3: `house`

- [ ] 3.1 Chores with repeat rules and the per-member view.
- [ ] 3.2 Shopping list → one expense in `money`.
- [ ] 3.3 Recipes (seed ~10, own text), meal plan, ingredients → shopping list.
- [ ] 3.4 Kitchen stock (minimum, expiry), inventory with warranty, maintenance, emergency numbers.

## Phase 4: `agenda` and `couple`

- [ ] 4.1 Calendar events, special dates, read-only items from other modules, conflict hint.
- [ ] 4.2 Conversation card decks (own prompts), quality time, journal.

## Phase 5: notifications

- [ ] 5.1 `family` alarm and `family_jobs` runner (the only alarm owner).
- [ ] 5.2 Web Push with a VAPID key pair generated and stored on first use; per-member kinds; in-app bell.
- [ ] 5.3 Service worker for the shell and push (no API caching).

## Phase 6: `worship`

- [ ] 6.1 Bundled city list, `adhan` with Kemenag parameters, Beranda countdown.
- [ ] 6.2 Hijri date and sunnah fasting days.
- [ ] 6.3 Child profiles, memorisation per surah, mutaba'ah, zakat calculators.

## Phase 7: release

- [ ] 7.1 Backup/restore check with a year of sample data; bundle size under the free plan.
- [ ] 7.2 Install and upgrade through the web installer on a throwaway account.
- [ ] 7.3 First tag `family/v0.1.0` (on request).

## Later (not scheduled)

- Email sending (password reset) with Cloudflare Email Sending.
- Receipt OCR and an assistant that proposes changes for approval (Workers AI).

## Log

- 2026-12-02: phase 0 (research, spec, plan, prototype); switched to self-hosted the same day; realtime moved
  into phase 1 as a core requirement; invitation links chosen for v1 (PLAN 1.7).
