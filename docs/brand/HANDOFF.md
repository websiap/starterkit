# Handoff: brand and installable app (PWA) on `main`

Read with `AGENTS.md`, [SPEC.md](./SPEC.md), [PLAN.md](./PLAN.md). Updated 2026-11-30.

## Where things stand

- PLAN tasks 1–5 are built and committed on `main` (local, **not pushed**): plugin `src/features/brand/`, the
  `putSetting` helper in `settings/server.ts`, `ProjectConfig.startUrl`, the client slot `account`, starter changes in
  `src/renderer.tsx`, `src/ui/Shell.tsx`, `src/ui/auth.tsx`, `src/public/layout.tsx`. Docs (README, plugin SPEC) done.
- `check-branches` passed on every branch except `usecase/donations` (a `package.json` conflict it already has with
  `origin/main`).
- `usecase/ruangtim` (worktree `../websiap-starterkit-ruangtim`) has local commit d1bdfc5 adding `'brand'` to
  `disabled`, on top of an unpushed merge of `origin/main`. It builds only after `main` is merged there.
- **Next** (task 6, needs the user's go-ahead): merge `main` into `usecase/ruangtim` and check it (`bun run check`,
  `bun run test`), push `main`, push `usecase/ruangtim`. Then task 7 on `usecase/lms`.

## Good to know

- Port 8787 is taken by another program on this machine; run dev on another port (`bun run dev -- --port 5199`).
- Browser checks: `playwright-core` from another project's `node_modules` (e.g. `~/Projects/gowa-manager`), pointed at
  `~/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`. Headless
  Chromium never fires `beforeinstallprompt`: dispatch a fake one with `prompt()` to test the install entry.
- The local dev database now has a logo, dark logo removed, and an icon uploaded (admin `admin`).
- The dev server's Tailwind does not see React files created after it started: restart it after adding pages.
- After login, the local admin lands on `/app` (not `/admin`).
