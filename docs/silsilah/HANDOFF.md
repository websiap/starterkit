# Silsilah Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/silsilah` from `main` `0b87207`, in the worktree `~/Projects/websiap-starterkit-silsilah`. Everything is committed; **nothing is pushed**. `check`, `test`, and `build` pass.
- Done: phases 0 to 3 (scaffolding; data model, rules, API; the tree page with Focus, Full, and Fan; Orang and profile pages; editors for people, relatives, and relationships; photos in R2; live updates).
- Not done: phase 4 onward (members page, history page, import and export, deploy notes).
- The R2 bucket `silsilah-files` does not exist anywhere: `bun run deploy` creates it. Local dev uses a simulated bucket.
- `docs/silsilah/spec-interactive.html` is the visual version of SPEC.md; SPEC.md stays canonical, so change both together.

## Next

PLAN.md phase 4: `/app/anggota` (edit access toggle, link account to person), `/app/riwayat` and the history on the profile (the profile already lists a person's history), tests for the member rules.

## Good to know

- HERITG source: `git clone --depth 1 https://github.com/Hamanto-Studio/heritg` into the scratchpad (commit `0bf58be`). A hook elides function bodies in command output: read ported files with the Read tool, or copy them with a script.
- Layout of the plugin: `shared/` (types, validation, kinship, i18n; no DOM), `app/tree/` (ported canvas code and its tests), `app/` (pages), `server.ts`, `plugin.ts`, `routes/`.
- `shared/i18n.ts` is HERITG's whole dictionary (English and Indonesian, 1,300 lines); the UI uses `createTranslator('id')`. Prune the unused keys when the UI is finished.
- Dev: `bun run dev` (port 5174 when 5173 is taken). Local account `admin` / `Password123!@#`. Browser checks: a Playwright install exists at `~/Projects/gowa-manager/node_modules/playwright-core` with Chromium in `~/.cache/ms-playwright/chromium-1243`; scripts in the session scratchpad seed a made-up family through the API and take screenshots.
- A new dependency was refused by the permission classifier (`bun add linkedom`); ask the user before adding any.
- Settings: `silsilah.title`, `silsilah.terminology`, `silsilah.hideLivingDetails`. `/admin` redirects to `/admin/users`; `home` and `notes` are disabled.
