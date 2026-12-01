# Handoff: brand and installable app (PWA) on `main`

Read with `AGENTS.md`, [SPEC.md](./SPEC.md), [PLAN.md](./PLAN.md). Updated 2026-11-30.

## Where things stand

- PLAN tasks 1–6 are done and pushed: `main` at 8cd3f7d (plugin `src/features/brand/`, `putSetting` in
  `settings/server.ts`, `ProjectConfig.startUrl`, client slot `account`, starter changes in `src/renderer.tsx`,
  `src/ui/Shell.tsx`, `src/ui/auth.tsx`, `src/public/layout.tsx`; README and plugin SPEC).
- `usecase/ruangtim` merged `main` with `'brand'` in `disabled` (b413534, pushed); its check and tests pass.
- `check-branches` passed on every branch except `usecase/donations` (a `package.json` conflict it already had with
  `origin/main`, not from this work).
- **Next**: PLAN task 7 on `usecase/lms` (worktree `../websiap-starterkit-lms`): `bun run sync-main`, then LMS's own
  public pages (`site/Document.tsx`, header) use `BrandHead` (`@/features/brand/head`) and `brandOf`
  (`@/features/brand/brand`).

## Good to know

- Port 8787 is taken by another program on this machine; run dev on another port (`bun run dev -- --port 5199`).
- Browser checks: `playwright-core` from another project's `node_modules` (e.g. `~/Projects/gowa-manager`), pointed at
  `~/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`. Headless
  Chromium never fires `beforeinstallprompt`: dispatch a fake one with `prompt()` to test the install entry.
- The local dev database now has a logo, dark logo removed, and an icon uploaded (admin `admin`).
- The dev server's Tailwind does not see React files created after it started: restart it after adding pages.
- After login, the local admin lands on `/app` (not `/admin`).
