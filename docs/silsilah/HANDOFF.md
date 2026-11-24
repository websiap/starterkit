# Silsilah Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/silsilah` from `main` `0b87207`, in the worktree `~/Projects/websiap-starterkit-silsilah`. Everything is committed; **nothing is pushed**. `check`, `test`, and `build` pass.
- Done: phases 0 to 5 (scaffolding; data model, rules, API; the tree page with Focus, Full, and Fan; Orang and profile pages; editors for people, relatives, and relationships; photos in R2; live updates).
- The "Later" list is built too: undo, duplicate finder and merge, read-only share links, offline reading.
- Phone navigation: `mobileNav` (a starter option, added on `main` in `fdae262`) is on in `src/project/config.ts`: Pohon, Orang, Riwayat as bottom buttons, everything else and the account in the "Lainnya" drawer. The tree sheet is shorter on phones so it ends above the bar. The top bar is sticky (`66594d4`).
- Not done: deploy to a test account (needs the user).
- The R2 bucket `silsilah-files` does not exist anywhere: `bun run deploy` creates it. Local dev uses a simulated bucket.
- `docs/silsilah/spec-interactive.html` is the visual version of SPEC.md; SPEC.md stays canonical, so change both together.

## Next

Ask the user to run `bun run deploy` for a test account (it creates the R2 bucket `silsilah-files`, sets the secrets, and builds), then walk through: sign in, add people, upload a photo, export `.heritg`, import it into a second install. Nothing has been pushed or deployed yet. Also try the share link and offline reading on the real domain (the worker only runs in a build, over HTTPS or localhost).

## Good to know

- HERITG source: `git clone --depth 1 https://github.com/Hamanto-Studio/heritg` into the scratchpad (commit `0bf58be`). A hook elides function bodies in command output: read ported files with the Read tool, or copy them with a script.
- Layout of the plugin: `shared/` (types, validation, kinship, i18n; no DOM), `app/tree/` (ported canvas code and its tests), `app/` (pages), `server.ts`, `plugin.ts`, `routes/`.
- `shared/i18n.ts` is HERITG's whole dictionary (English and Indonesian, 1,300 lines); the UI uses `createTranslator('id')`. It was left whole on purpose: the ported tests exercise the English paths, and some keys are looked up dynamically. Pruning it would shrink the bundle a little and needs the tests rewritten.
- Dev: `bun run dev` (port 5174 when 5173 is taken). Local account `admin` / `Password123!@#`. Browser checks: a Playwright install exists at `~/Projects/gowa-manager/node_modules/playwright-core` with Chromium in `~/.cache/ms-playwright/chromium-1243`; scripts in the session scratchpad seed a made-up family through the API and take screenshots.
- A new dependency was refused by the permission classifier (`bun add linkedom`); ask the user before adding any.
- Settings: `silsilah.title`, `silsilah.terminology`, `silsilah.hideLivingDetails`. `/admin` redirects to `/admin/users`; `home` and `notes` are disabled.
