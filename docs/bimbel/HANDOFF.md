# Handoff: bimbel

## Where the work stands (2026-11-24)

- Branch `usecase/bimbel`, made from `main` at `0b87207`, checked out in the worktree `../websiap-starterkit-bimbel`. One commit, documents only. Nothing pushed.
- Committed: SPEC.md, PLAN.md, spec-interactive.html, prototypes/, and `AGENTS.project.md`. No application code yet; `init-project` has not run.
- Decisions settled by the user on 2026-11-24 (SPEC §9): username sign-in for everyone, SPP installments (one receipt per payment), configurable lesson days, automatic billing on/off with a chosen day of the month (1–28), other defaults kept. Documents and prototypes follow them.
- Naming (user decision, 2026-11-24): the project is called **bimbel** everywhere (branch, plugin, tables, RPC methods, settings, Worker name, docs). Do not use the reference app's name as a project term; it appears only in links to the reference repository.
- Waiting for the user: approval to start phase 0.

## Next

PLAN phase 0, once the user approves: `bun run init-project bimbel`, project config, the plugin skeleton with migration `bimbel_0001_core`, `actorOf` and the `session` hook, `bun run seed`.

## Good to know

- Prototypes: open `docs/bimbel/prototypes/index.html` through any static server (`python3 -m http.server` in `docs/bimbel`), or `spec-interactive.html`, which embeds them. Data is fictional and kept in the browser's localStorage (`bimbel-proto-v2`); "Reset data" restores it. `assets/theme.js` is the starter's theme for the Tailwind browser CDN (copied from `usecase/donations`).
- During review, `docs/bimbel` was served on the Tailscale address `http://100.97.194.125:8770/` (`python3 -m http.server 8770 --bind 100.97.194.125`); it runs only while a session keeps it up.
- The prototypes were last checked with Playwright (headless Chromium from `~/.cache/ms-playwright`) after the rename: no page errors for the Pusat and Cabang viewers; generate, pay in full and in installments, overpayment refused, assign, auto-assign, schedule conflict, lesson-day setting, automatic-billing setting, scan and promotion behave as SPEC describes.
- Reference source: `opensrc path imismaindra/SIMANLES` (read for behaviour only).
