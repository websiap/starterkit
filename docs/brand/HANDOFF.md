# Handoff: brand and installable app (PWA) on `main`

Read with `AGENTS.md`, [SPEC.md](./SPEC.md), [PLAN.md](./PLAN.md). Updated 2026-11-30.

## Where things stand

- Design approved by the user in an interview (SPEC section 9). Only these three docs exist; no code.
- **Next**: PLAN task 1 on `main` (`/home/fadlee/Projects/websiap-starterkit`), when the user asks to build it.
- Asked by the LMS project (`usecase/lms`, worktree `../websiap-starterkit-lms`): after `main` has it, sync there and
  wire LMS's own public pages (PLAN task 7).

## Good to know

- Reference implementation: `usecase/ruangtim` (`src/features/ruangtim/logo.ts`, `admin/AppPage.tsx`,
  `routes/public/manifest.webmanifest.tsx`, `src/project/head.tsx`). It stores the logo in R2; `brand` uses the
  Durable Object database instead.
- ruangtim must get `'brand'` in `disabled` before `main` is pushed (path collision); worktree
  `../websiap-starterkit-ruangtim`.
- Port 8787 is taken by another program on this machine; run dev on another port (`bun run dev -- --port 5199`).
- Browser checks: Playwright installed outside the repo, pointed at
  `~/.cache/ms-playwright/chromium_headless_shell-1243/*/chrome-headless-shell`.
- The dev server's Tailwind does not see React files created after it started: restart it after adding pages.
