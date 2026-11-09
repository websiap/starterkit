# Settings Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step (each step ends with one or more commits named after it, prefix `settings:`).
3. Run `bun install && bun run check && bun run test && bun run build` before continuing. If one of these fails on a clean tree, fix that first.
4. Add short notes under **Log** when a decision changes or something surprising happens.

Rules for every step:
- Keep `check`, `test`, and `build` green at the end of the step.
- New behaviour goes test-first: write the failing test, watch it fail, then implement.
- No `Co-Authored-By` lines in commits.
- No remote deploy, secret change, or push without asking the user.
- Work on `main`. Merging into `usecase/*` branches is a separate, later step (step 9) and needs the user's go-ahead.

## Steps

### 0. Preparation
- [x] Grilling session; write SPEC.md and PLAN.md.

### 1. Declarations, registry, validation (pure code, no database)
- [x] `src/features/settings/define.ts`: setting and section types per SPEC (common fields, eight types, `public` forbidden on `secret` at the type level), `defineSettings()` for inference.
- [x] `src/features/settings/contract.ts`: `validateSetting(definition, value)` with the built-in checks per type and the optional `validate` hook. Indonesian error messages. No React, Hono, or database imports.
- [x] `src/features/settings/registry.ts`: collect `/src/features/*/settings.ts` with `import.meta.glob` (eager), merge into one typed map, apply `/src/settings.overrides.ts` when present. Throw on bad key format, duplicate key, duplicate section, unknown section, override of unknown key, override of a non-allowed field, invalid overridden default.
- [x] Make the registry's core checks a pure function (`buildRegistry(modules, overrides)`) so tests can pass fake modules; the glob wiring stays a thin wrapper.
- [x] Confirm `import.meta.glob` works in all three places it runs: the Durable Object bundle, the admin client bundle, and the Vitest workers pool. Note the result in Log.
- [x] Tests (`tests/settings-registry.test.ts`, `tests/settings-validation.test.ts`): every throw case above, every type's checks, `validate` hook, the real registry imports without throwing.

### 2. Storage and server reads/writes
- [x] Migration `0004_settings` (table per SPEC).
- [x] `src/features/settings/server.ts`: `getSetting`, `listSettingsForAdmin` (non-secret part), `listPublicSettings`, `saveSettings` (registered key, same section, not hidden, validate all then one `transactionSync`, `null` resets, `updated_at`/`updated_by`).
- [x] RPC on `Db`: `adminSettings(token)`, `saveSettings(token, sectionId, changes)`, `publicSettings()`. Admin role checked like the other admin operations.
- [x] Tests (`tests/settings.test.ts`): missing row → default, orphan row ignored, invalid stored value → default, all-or-nothing save, wrong section rejected, hidden key rejected, reset deletes the row, `updated_by` recorded, member token rejected.
- [x] Temporary test-only declarations: use fake modules through `buildRegistry`, or the first real settings from step 4. Do not add example settings that would ship.

### 3. Secrets
- [x] `SETTINGS_KEY`: add to `.dev.vars.example` (`# @generate hex32 ci` and the comment from SPEC), `secrets.required` in `wrangler.jsonc`, `src/cloudflare-env.d.ts`, and the Vitest config.
- [x] `src/features/settings/crypto.ts`: AES-256-GCM, `v1:<iv>:<ciphertext>`, key name as additional authenticated data, fail closed on missing or malformed key.
- [x] `getSecret(storage, env, key)`: env lock first, then decrypt. Decryption failure → `null` and one log line.
- [x] Secret handling in `saveSettings` (encrypt on write, `null` deletes, reject env-locked keys) and in `listSettingsForAdmin` (`{ configured, source, updated_at }`, never a value).
- [x] Tests (`tests/settings-secrets.test.ts`): round trip, stored text ≠ plaintext, ciphertext moved to another key fails, missing key fails closed while non-secret settings still work, wrong key → `null`, env lock wins and rejects saves, admin listing never contains the plaintext.

### 4. HTTP routes and the first real settings
- [x] `src/routes/api/admin/settings/index.ts` (`GET`) and `src/routes/api/admin/settings/[section].ts` (`PUT`, `422` with `{ errors }`).
- [x] `src/routes/api/auth/settings.ts` (`GET`, public settings only). Check that the `[action].ts` route under `api/auth` does not shadow it; adjust if it does and note it in Log.
- [x] `src/features/auth/settings.ts`: section `auth` (order 100), `auth.publicSignup`.
- [x] `src/features/site/settings.ts` (new feature folder holding only declarations): section `site` (order 0), `site.title` with default `APP_NAME`.
- [x] Tests: access per folder (anonymous, member, admin), `422` shape, public route returns only `public: true` keys, no secret plaintext in any response body (use a test-only secret declaration through `buildRegistry`, or a real one if one exists by then).

### 5. Move `PUBLIC_SIGNUP` and use `site.title`
- [x] `auth.register` reads `auth.publicSignup` inside the Durable Object; drop the `publicSignup` parameter and the import in `db.ts`.
- [x] Signup redirect in `src/index.tsx` reads `publicSettings()`; the signup screen gets the flag the same way it does today (check how `authStatus` or the auth SPA learns about signup, and switch that source).
- [x] Public layout and page titles use `site.title`. Session cookie still derives from `APP_NAME`.
- [x] Remove `PUBLIC_SIGNUP` from `src/app.config.ts`.
- [x] Update existing auth tests that relied on the parameter: they now save the setting first.
- [x] Tests: signup refused when off, member signup works when on, first-admin bootstrap ignores the setting, public header shows a saved `site.title`.

### 6. Admin UI
- [x] Add the shadcn `switch` component to `src/ui/components` (missing today).
- [x] `src/features/settings/admin/Settings.tsx` and route `src/routes/admin/settings.tsx`; nav item "Pengaturan" in `src/admin.tsx`.
- [x] One card per section (sorted by `order`), fields in declaration order, renderer per type per SPEC.
- [x] Per card: dirty tracking, **Simpan** sends only changed keys, server errors under fields, "Reset ke default" per field, "Diubah <date> oleh <username>".
- [x] Secret field: "Tersimpan · diubah …" / "Belum diatur", **Ganti** and **Hapus**, env-locked state.
- [x] Client-side validation with `validateSetting` before sending.
- [x] Use the existing patterns: `useQuery`/`queryClient` from `src/ui/shared.ts`, `useUnsaved` for unsaved changes, `sonner` toasts.
- [x] Verify in a browser against `bun run dev`: save, validation error, reset, secret set/replace/delete, env-locked secret, member cannot open the page, public header updates after saving `site.title`. Note the result in Log.

### 7. Dev and deploy scripts
- [x] `scripts/lib/dev-vars-template.ts`: shared template parser (keys, comment lines, directive with generator and `ci` flag). `setup-dev-vars.mjs` uses it; behaviour unchanged.
- [x] `scripts/deploy.mjs`: drop the hard-coded `rules`; generation rules, minimum length, and the backup hint come from the template.
- [x] `--generate-missing` flag: in a non-interactive run, generate missing secrets marked `ci` without printing them; secrets without `ci` still fail unless supplied through the environment.
- [x] Tests (`tests/dev-vars-template.test.ts`): parser cases (generator, `ci`, `@prompt`, comment extraction, blank line resets the block).
- [x] Check the deploy script against a fake `wrangler` as done on 2026-11-07 (secret present, missing with and without `ci`, env value, terminal prompt). Note the result in Log. No real deploy without asking.

### 8. Documentation
- [x] README: "Adding settings to a feature" (declaration example, types, `public`, secrets, overrides file), `SETTINGS_KEY` in setup and deploy sections, new-project checklist.
- [x] `docs/starter/SPEC.md`: remove `PUBLIC_SIGNUP` references, point to `docs/settings/SPEC.md`.
- [x] Mark SPEC.md status as implemented.

### 9. Downstream branches (ask the user first)
Each branch is its own checklist: merge `main`, resolve conflicts, move project constants that admins should edit into `features/<name>/settings.ts`, set project defaults (for example `site.title`) through `src/settings.overrides.ts`, make `check`, `test`, and `build` pass. Merge commits stay local until the user says to push.
- [x] `usecase/cms` (merge `5ed7320`)
- [ ] `usecase/absensi`
- [ ] `usecase/ai-agent-meal-helper`
- [ ] `usecase/gobiz-bridge` (it has its own `DATA_KEY`; decide how it sits next to `SETTINGS_KEY`)

## Log

- 2026-11-09: SPEC agreed in a grilling session (22 questions). Plan written.
- 2026-11-09 (step 1): `import.meta.glob` verified in all three places with a temporary `features/zz/settings.ts` (removed afterwards): Vitest workers pool finds the file; `vite build` puts the keys into both the Worker bundle (`dist/starter/index.js`) and the admin client bundle. Nothing imports the registry yet, so steps 2 and 6 import it for real.
- 2026-11-09 (step 1): Typed keys come from module augmentation: each settings file ends with `declare module '@/features/settings/define' { interface SettingValues extends ValuesOf<typeof declaration> {} }`. Checked with `tsc` and `@ts-expect-error` probes (wrong value type, unknown key, public secret, select without options). `defineSettings<const T>` keeps literal types and still accepts the mutable-array constraint.
- 2026-11-09 (step 1): Additions beyond SPEC, now written into SPEC: base defaults are validated too (not only overridden ones), section ids must match `/^[a-z][a-z0-9-]*$/`, sections are registered before settings so a project file can add a setting to another file's section, a secret with a `default` throws, overriding a secret's `default` throws.
- 2026-11-09 (step 1): Settings files for `auth` and `site` (step 4) must include the `declare module` block, or `getSetting` will not know their keys.
- 2026-11-09 (step 2): Server functions take the registry as a last parameter (default: the real one), so tests build a fake registry with `buildRegistry` and ship no example settings. `readSetting(sql, registry, key)` is the untyped core; `getSetting(sql, key)` is the typed wrapper (its key type stays `never` until step 4 adds the first real settings file).
- 2026-11-09 (step 2): `administrator()` and `sessionHash()` are now exported from `features/auth/server.ts` and reused for the admin check inside the same `transactionSync` as the write.
- 2026-11-09 (step 2): Secrets are fenced off until step 3: `saveSettings` answers 422 for a secret key, `adminSettings` leaves secrets out, and `readSetting`/`getSetting` throw for them (use `getSecret`, step 3). Step 3 must replace all three rules.
- 2026-11-09 (step 2): `isDefault` means "no valid saved row". Saving a value equal to the default still writes a row, so the form shows "Reset ke default" for it. A setting that is both `hidden` and `public` is still returned by `publicSettings`.
- 2026-11-09 (step 2): Error statuses from `saveSettings`: 401/403 (not admin), 404 (unknown section), 400 (`changes` is not an object), 422 with `{ errors }` keyed by setting key. An unknown, hidden, or wrong-section key all get the same message, so the response does not reveal hidden keys.
- 2026-11-09 (step 3): `.dev.vars.example` uses `# @generate hex32` for `SETTINGS_KEY` for now. `setup-dev-vars.mjs` only understands one word after `@generate`, so `hex32 ci` would silently stop dev from generating the key. Step 7 adds the `ci` flag together with the shared parser. For the same reason `deploy.mjs` got a temporary hard-coded `SETTINGS_KEY` rule; step 7 removes the whole `rules` object.
- 2026-11-09 (step 3): `adminSettings`, `saveSettings` and `getSecret` now take `env` right after `storage`; `Db` passes `this.env`. Tests pass plain objects (`{ SETTINGS_KEY, OPENAI_API_KEY }`) to try missing, wrong, and locked cases without touching the real bindings.
- 2026-11-09 (step 3): A missing or malformed `SETTINGS_KEY` makes a secret save answer 422 on that key instead of throwing (SPEC said "throw"; a 500 would tell the admin nothing). `getSecret` still throws. SPEC updated.
- 2026-11-09 (step 3): The admin listing gains `unavailable` on secrets (true when `SETTINGS_KEY` is unusable and no env value covers it). Not in the original SPEC; the form needs it to explain why a secret cannot be saved.
- 2026-11-09 (step 3): Mutation check: leaking the plaintext into the secret listing fails two tests (round trip and "no leaks"); reverted.
- 2026-11-09 (step 3): The local `.dev.vars` of this checkout also has a `DATA_KEY` line that belongs to another branch; the template script leaves unknown keys alone.
- 2026-11-09 (step 4): `/api/auth/settings` is not shadowed by `routes/api/auth/[action].ts`: the route loader in `src/index.tsx` registers files without `[` first, so the static path wins. A test fails with the 404 body if that order ever changes.
- 2026-11-09 (step 4): `auth.publicSignup` can be saved now, but nothing reads it until step 5 (`register` still uses `PUBLIC_SIGNUP`). Do not deploy between steps 4 and 5.
- 2026-11-09 (step 4): No route-level "secret never appears" test: the real registry has no secret yet, and the route forwards the result of `adminSettings` unchanged. That guarantee is tested where the secret states are built (`tests/settings-secrets.test.ts`). Add a route-level test with the first real secret (for example an AI key).
- 2026-11-09 (step 4): `getSetting(sql, 'auth.publicSignup')` and `getSetting(sql, 'site.title')` type as `boolean` and `string` (checked with a temporary `@ts-expect-error` probe); unknown keys and wrong types are compile errors.
- 2026-11-09 (step 4): Types returned through the Durable Object RPC stub lose their shape (`SettingState.value` is `unknown`), so tests that call `db.adminSettings()` directly cast the result. Routes are unaffected.
- 2026-11-09 (step 5): The read half of `settings/server.ts` moved to `settings/read.ts` (`getSetting`, `readSetting`, `publicSettings`, `savedRows`, `stateOf`). `auth/server.ts` needs `getSetting`, and `settings/server.ts` already imports the admin check from `auth/server.ts`, so one file would have made an import cycle. `server.ts` re-exports the three read functions, so callers did not change.
- 2026-11-09 (step 5): One middleware in `src/index.tsx` loads `publicSettings()` once per page request (not for `/api/*`) into `c.get('publicSettings')`. Cost: one extra Durable Object call per page view, including `/` and the 404 page that did not touch the database before. Keep that in mind for the Free plan's daily Durable Object request limit.
- 2026-11-09 (step 5): SPA shells embed the public settings as `<script id="public-settings" type="application/json">`, with `<` escaped to `\u003c`; `src/ui/site.ts` reads it once (`publicSettings`, `SITE_TITLE`). So the login page knows whether to show "Buat akun" without a fetch or a flash. A test checks that a title containing `</script>` cannot break out.
- 2026-11-09 (step 5): Beyond the plan: the sidebar brand in `Shell.tsx` and the headings in `ui/auth.tsx` use the site title too, not only the public pages. The name in a SPA changes after a reload, not live (step 6: reload or update `SITE_TITLE` after saving `site.title`).
- 2026-11-09 (step 5): Behaviour is unchanged by default: `auth.publicSignup` defaults to `false`, like the removed `PUBLIC_SIGNUP`. The session cookie still derives from `APP_NAME`.
- 2026-11-09 (step 5): README and `docs/starter/*` still mention `PUBLIC_SIGNUP`; step 8 rewrites them. The client side of the embed (`src/ui/site.ts`, `auth.tsx`, `Shell.tsx`) is covered by type-check and build only, not yet seen in a browser; step 6's browser check must include the login page and the sidebar.
- 2026-11-09 (step 6): Verified in a headless Chrome against `vite dev` with a clean local state (the real `.wrangler/state` was moved aside and put back afterwards): login page shows the site title and no "Buat akun" link; `/admin/settings` renders sections in `order`; edit → Batalkan/Reset/Simpan states per card; required and range errors; save updates the sidebar and tab title without a reload (`updatePublicSettings`); reset to default deletes the row; the switch persists across a reload; a temporary `features/zz/settings.ts` (removed afterwards) showed every field type (textarea, number, select, multiselect, time, secret, env-locked secret, hidden setting not shown); secret flow (set → "Tersimpan · diubah … oleh …" → Hapus → "Belum diatur"); the plaintext never appeared in the DOM or in `GET /api/admin/settings`; the env-locked secret's value (`AUTH_PEPPER` in the test) never appeared either; a faked 422 shows the message under the right field plus a toast; the unsaved-changes guard asks once for the whole page (dismiss stays, accept navigates).
- 2026-11-09 (step 6): Not seen in a browser: the `unavailable` alert (needs a missing `SETTINGS_KEY`; covered by server tests), setting a time value (the time control was rendered but not edited), light theme, and a narrow mobile width.
- 2026-11-09 (step 6): `request()` in `src/ui/shared.ts` now throws `RequestError` (message, `status`, parsed `data`) instead of a plain `Error`, so the form can read `errors` from a 422. Backwards compatible: it still extends `Error` with the same message.
- 2026-11-09 (step 6): `src/ui/site.ts` became a small store (`getPublicSettings`, `updatePublicSettings`, `useSiteTitle`) so the site title can change live. `SITE_TITLE` and `publicSettings` exports are gone; `Shell.tsx` and `auth.tsx` use the new functions.
- 2026-11-09 (step 6): After a server-side error (422) the Simpan button stays disabled until the field with the error is edited; the server's message clears when you touch that field. Client validation (`validateSetting`) runs on every edit, so in the real settings a 422 only happens for rules the client does not know.
- 2026-11-09 (step 6): "Reset ke default" next to a field that has an unsaved edit but no saved value just discards that edit (the saved state is already the default); next to a saved value it marks the key for deletion, which Simpan sends as `null`.
- 2026-11-09 (step 7): The parser is `scripts/lib/dev-vars-template.ts`, not `.mjs` as the plan said: `tsc` checks it, tests import it without a `.d.mts`, and Bun runs it from the `.mjs` scripts. It uses no Node API, so it also runs inside the Workers test pool.
- 2026-11-09 (step 7): New directive `# @min <n>`, not in the original SPEC. Deriving the minimum from the generator (`hex32` = 64) would have made `deploy` reject a 40-character `AUTH_PEPPER` from the environment, which the app accepts (it needs 32). `AUTH_PEPPER` is `@min 32`, `SETTINGS_KEY` is `@min 64`. SPEC updated.
- 2026-11-09 (step 7): The template's comment block above each key is now what `deploy` prints as the explanation, so `AUTH_PEPPER` got its own "Back it up" lines (the file header lost that sentence) and `SETTINGS_KEY` got `@generate hex32 ci`. A template mistake (unknown generator, unknown directive, bad `@min`) now fails `bun run dev` and `bun run deploy` with the line number instead of being ignored.
- 2026-11-09 (step 7): Checked `scripts/deploy.mjs` in a sandbox copy against a fake `wrangler` (nothing touched Cloudflare): all secrets present; ci secret missing without a terminal (fails, names the flag); with `--generate-missing` (stores 64 characters, prints no value); non-ci secret with the flag and no terminal (fails, no flag hint); unknown flag; env `AUTH_PEPPER` of 40 (accepted) and 20 (rejected) characters; env `SETTINGS_KEY` of 60 (rejected) and 64 (stored, preferred over generating); in a pseudo-terminal: answer yes (generates, prints the value once with the explanation), answer no then type a value (stored), and the flag in a terminal (no prompt, no value). `scripts/setup-dev-vars.mjs` in the sandbox: fresh file (generates both and copies the comment lines), rerun changes nothing, a filled value is kept while an empty one is filled, a bad template fails with its line number. The real `.dev.vars` was run through it and did not change.
- 2026-11-09 (step 7): Not tested: a real `wrangler secret put` against Cloudflare (the 2026-11-07 note still stands: confirm it on the first real deploy), and `bun run deploy --generate-missing` on the real repo (running it would deploy). Argument forwarding itself was checked with a throwaway package whose `deploy` script has the same shape (`bun <file>`): `bun run deploy --generate-missing` delivered `["--generate-missing"]` to the script.
- 2026-11-09 (step 8): README gained a "Settings" section (declare, read, public settings, secrets, project overrides, behaviour to know), the new scripts and `SETTINGS_KEY` in Deploy, the `.dev.vars.example` rules in "Start a new project", the next free migration number (`0005_`), and two lines in Gotchas. Every TypeScript snippet in it was copied verbatim into a scratch file and type-checked (including that `getSetting(..., 'attendance.grace')` is a `number`); the `src/settings.overrides.ts` example was run through the real glob (new default shown on the public page, `hidden` removed the field from the admin listing). Both scratch files were removed.
- 2026-11-09 (step 8): The settings SPEC had drifted from the build in three places and was corrected: the read functions live in `settings/read.ts`, `saveSettings` takes the session token (not a user id) and returns 401/403/404/400/422, and the admin UI section lists Batalkan, client-side validation, the unsaved-changes guard, and live update of the site title. A new "Public settings in pages" section records the per-request middleware, its Durable Object cost, and the embedded JSON.
- 2026-11-09 (step 8): `docs/starter/SPEC.md` points to the settings spec and no longer mentions `PUBLIC_SIGNUP` as a constant; `docs/starter/PLAN.md` keeps its history and got one log line.
- 2026-11-09 (step 9, found while merging into `usecase/cms`): nine settings tests failed there because they wrote `'Starter'` and the starter's header, footer, and home-page markup into the assertions, while a project has its own `APP_NAME`, layout, and home page. Fixed on `main` first, so the next merge into any branch needs no test edits: the tests use `APP_NAME`, and the markup assertions moved to `tests/site-layout.test.ts` ("the starter's own layout"), which a project with its own layout replaces. `tests/site.test.ts` keeps only what every project shares (page title, embedded JSON, `/signup` redirect).
- 2026-11-09 (step 9, `usecase/cms`): merged `main` (merge `5ed7320`, local only, not pushed). 6 conflicts, all in files that exist to be edited per project, none in the settings engine: `app.config.ts` (`APP_NAME 'Ruang'` next to the removed `PUBLIC_SIGNUP`), `index.tsx` (`export { RuangCmsDb }` next to the new `PublicSettings` import), `migrations.ts` (both sides appended to the one list), `admin.tsx` (nav entries and the icon import), `public/layout.tsx` and `routes/public/index.tsx` (cms replaced the starter's demo layout and home page). Resolutions: keep cms identity, `0004_settings` before `cms_0001..3`, cms nav plus "Pengaturan", cms home page and layout.
- 2026-11-09 (step 9, `usecase/cms`): the cms public layout keeps its design, but the brand is now `site.title` in lowercase plus the accent dot (`ruang.` by default, identical markup to before), so renaming the site in Pengaturan renames it everywhere. The tagline "Sebuah ruang untuk berbagi cerita." and the nav labels stay hardcoded; a `site.tagline` setting would be the next candidate. `site.title` needs no override on cms: its default is `APP_NAME`, which is `Ruang`.
- 2026-11-09 (step 9, `usecase/cms`): checks on the merged branch: `tsc` clean, 180 tests pass (the cms tests and the settings tests), build succeeds. Upgrade path checked with a throwaway test: a cms database that already holds posts and categories gets `0004_settings` applied afterwards, the data stays, and the runner accepts the migration recorded after the cms ones. Not checked in a browser: the cms public pages and `/admin/settings` on cms.
- 2026-11-09 (step 9, lessons for the next branches): the leaks were in tests, not in code (see the earlier entry about `site-layout.test.ts`), and are fixed on `main`. The remaining conflicts are the append-only lists (`migrations.ts`, the nav array in `admin.tsx`) and adjacent lines around per-project constants. Fixing those belongs to the general extension system that SPEC lists as a non-goal for this work; each new branch will hit the same two. Merge order worth keeping: resolve `migrations.ts` with starter migrations first, then the branch's own prefix.

