# Keluarga Kita: plan

The spec is [SPEC.md](SPEC.md). Each phase ends with `bun run check`, `bun run test`, and a browser check with the
local account; a phase is done when its acceptance list passes. Mark steps `[x]` as they land and add a line to the
log at the end.

## Phase 0: spec and prototype

- [x] 0.1 Study seruma.app, ahluna.app, rumiq.id (behaviour only).
- [x] 0.2 Branch `usecase/family`, `init-project family --app-name "Rumah Kita"`.
- [x] 0.3 `SPEC.md`, this plan, `HANDOFF.md`, `AGENTS.project.md`.
- [x] 0.4 Interactive prototype `docs/family/prototype/index.html` (sample data, no backend).
- [x] 0.5 Switch to self-hosted: one deployment per family; no trial, price, payment, or operator.
- [x] 0.6 User answers the open questions in SPEC 9: name "Keluarga Kita", worship after the first release.
- [x] 0.7 Adopt meal helper's recipe, meal plan, and shopping shape; add the assistant and MCP tools (SPEC 4.4, 4.8).
- [x] 0.8 Asset module (SPEC 4.9) in spec and prototype: schedules for tax and servicing, warranty, documents, value.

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

Every later phase repeats the realtime check for its own screens (two browsers, no refresh), and adds its plugin's
`tools.ts` (SPEC 4.8, 5) with tool tests next to the plugin (pattern: `features/notes/tools.test.ts`): a tool of a
turned-off module is not listed and answers like an unknown one; a personal wallet stays private.

## Phase 2: `money`

- [ ] 2.1 Wallets (shared and personal), categories (seed list), entries, transfers, balances.
- [ ] 2.2 Budgets with 80%/100% state; Beranda card.
- [ ] 2.3 Recurring bills, "Bayar", overdue; reminder jobs (in-app first).
- [ ] 2.4 Debts with installment calculator (flat, annuity, murabahah); savings goals; net worth (asset values join in 3.7).
- [ ] 2.5 Reports (6-month cash flow, by category, by member, budget vs actual); CSV export.
- [ ] 2.6 Receipt photo on an entry.

## Phase 3: `house` and `assets`

- [ ] 3.1 Chores with repeat rules and the per-member view.
- [ ] 3.2 Shopping lists (named, items with `recipe_id`) → one expense in `money`.
- [ ] 3.3 Recipes with structured ingredients and scaling (seed ~10, own text), meal plan with `recipe_id`,
      ingredients → shopping list merging same name and unit and leaving out what stock covers. Data shape from
      `usecase/ai-agent-meal-helper` (`features/meals`), shared instead of per user, tables `house_*`.
- [ ] 3.4 Kitchen stock (minimum, expiry), emergency numbers.
- [ ] 3.5 Plugin `assets` (SPEC 4.9): assets with kind, number, location, user, purchase, odometer; value history;
      warranty; documents in R2 (`assets/<id>`); edit with `version`, delete with schedules, history, and files.
- [ ] 3.6 Schedules (months and km, whichever first) with suggestions per kind; "Selesai" writes the record, moves
      the next due date and km, updates the odometer, and records the expense in `money` in the same write;
      history by hand; letting go (sold, given, broken, lost; sale as income).
- [ ] 3.7 Beranda card, read-only calendar items, `family_jobs` reminders, net worth in `money` from active asset
      values; `tools.ts` for every operation.

## Phase 4: `agenda` and `couple`

- [ ] 4.1 Calendar events, special dates, read-only items from other modules, conflict hint.
- [ ] 4.2 Conversation card decks (own prompts), quality time, journal.

## Phase 5: notifications

- [ ] 5.1 `family` alarm and `family_jobs` runner (the only alarm owner).
- [ ] 5.2 Web Push with a VAPID key pair generated and stored on first use; per-member kinds; in-app bell.
- [ ] 5.3 Service worker for the shell and push (no API caching).

## Phase 6: assistant (`ai`, SPEC 4.8)

Adapted from `usecase/ai-agent-meal-helper` (`features/ai`, `features/meals/chat.ts`, `app/Chat.tsx`).

- [ ] 6.1 Check that the starter's tool registry (`src/server/tools.ts`, `callTool`) can run a tool for a signed-in
      member without an MCP grant (`ToolCaller` takes a `grantId`). If not, add that on `main` first (old behaviour
      as default), then `bun run sync-main`.
- [ ] 6.2 Plugin `ai`: provider settings (`settings.ts`), `aiConfig` read method, module switch `family.modules.ai`
      (off by default).
- [ ] 6.3 `Chat` Durable Object per member: `CHAT` binding and migration in `wrangler.jsonc`, export in
      `src/durable-objects.ts`, dependencies `@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, `typebox`.
      Tools built from the registry, filtered to enabled modules and the member's role. Session gap, one turn at a
      time (409), images left out of history, `userDeleted` erases the chat.
- [ ] 6.4 Asisten screen: streamed reply, photo attachments to R2 (`ai/<id>`), result cards with "Batalkan" for
      created records, Aktivitas marked "lewat Asisten", "Tanya Asisten" card on Beranda, provider notice.
- [ ] 6.5 Receipt photo → expense; recipe photo → recipe.

Tests: module off answers 404 and offers no tools; not set up answers the Indonesian message; a member cannot reach
another member's personal wallet or the couple module through a tool; a second turn while one runs answers 409; a
write by the assistant reaches a second browser over the socket.

## Phase 7: release

- [ ] 7.1 Backup/restore check with a year of sample data; bundle size under the free plan.
- [ ] 7.2 Install and upgrade through the web installer on a throwaway account.
- [ ] 7.3 First tag `family/v0.1.0` (on request).

## Phase 8: `worship` (after `family/v0.1.0`)

- [ ] 8.1 Bundled city list, `adhan` with Kemenag parameters, Beranda countdown.
- [ ] 8.2 Hijri date and sunnah fasting days.
- [ ] 8.3 Child profiles, memorisation per surah, mutaba'ah, zakat calculators.

## Later (not scheduled)

- Email sending (password reset) with Cloudflare Email Sending.
- Workers AI as a zero-setup provider for the assistant.

## Log

- 2026-12-02: phase 0 (research, spec, plan, prototype); switched to self-hosted the same day; realtime moved
  into phase 1 as a core requirement; invitation links chosen for v1 (PLAN 1.7); meal data and assistant adapted
  from `usecase/ai-agent-meal-helper`, MCP tools per plugin, assistant as phase 6; named "Keluarga Kita";
  worship moved after the first release (phase 8). Phase 0 done. Same day: every record in the prototype made
  editable; asset module added (SPEC 4.9, PLAN 0.8 and 3.5–3.7), replacing money's asset list and house's
  inventory and maintenance.
