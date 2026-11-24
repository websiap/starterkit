# Silsilah Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/silsilah` from `main` `0b87207`, in the worktree `~/Projects/websiap-starterkit-silsilah`. Everything is committed; **nothing is pushed**. `check`, `test`, and `build` pass.
- Done: phase 0 (scaffolding), phase 1 (data model, rules, `/api/silsilah` routes, tests), phase 2 (the tree page with Focus, Full, and Fan views; Orang list; profile; palette search; HERITG's layout and routing code ported with its tests).
- Not done: phase 3 onward (editing, photos upload, live updates, members, history page, import and export, deploy notes). The tree page's add and edit buttons are placeholders (`addRelative` and `edit` in `app/TreePage.tsx` do nothing yet).
- The R2 bucket `silsilah-files` does not exist anywhere: `bun run deploy` creates it. Local dev uses a simulated bucket.
- `docs/silsilah/spec-interactive.html` is the visual version of SPEC.md; SPEC.md stays canonical, so change both together.

## Next

PLAN.md phase 3, first step: the person editor (dialog), add relative from the selected person, the relationship dialog, delete with confirmation. The API is ready (`POST /people` takes `relations`, `PATCH` and `DELETE` carry `version`). Wire them to `edit` and `addRelative` in `TreePage.tsx` and the profile page.

## Good to know

- HERITG source: `git clone --depth 1 https://github.com/Hamanto-Studio/heritg` into the scratchpad (commit `0bf58be`). A hook elides function bodies in command output: read ported files with the Read tool, or copy them with a script.
- Layout of the plugin: `shared/` (types, validation, kinship, i18n; no DOM), `app/tree/` (ported canvas code and its tests), `app/` (pages), `server.ts`, `plugin.ts`, `routes/`.
- `shared/i18n.ts` is HERITG's whole dictionary (English and Indonesian, 1,300 lines); the UI uses `createTranslator('id')`. Prune the unused keys when the UI is finished.
- Dev: `bun run dev` (port 5174 when 5173 is taken). Local account `admin` / `Password123!@#`. Browser checks: a Playwright install exists at `~/Projects/gowa-manager/node_modules/playwright-core` with Chromium in `~/.cache/ms-playwright/chromium-1243`; scripts in the session scratchpad seed a made-up family through the API and take screenshots.
- A new dependency was refused by the permission classifier (`bun add linkedom`); ask the user before adding any.
- Settings: `silsilah.title`, `silsilah.terminology`, `silsilah.hideLivingDetails`. `/admin` redirects to `/admin/users`; `home` and `notes` are disabled.
