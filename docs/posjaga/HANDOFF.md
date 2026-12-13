# Handoff: PosJaga (`usecase/posjaga`)

Read with `AGENTS.md`, `AGENTS.project.md`, [SPEC.md](./SPEC.md), and [PLAN.md](./PLAN.md) (step status).

## Where things stand (2026-12-14)

- Phases 0 to 5 are built: the server, the offline outbox, the officer's app, and the admin's pages. `bun run check`,
  `bun run test`, and `bun run build` pass. The branch is local: not pushed, nothing deployed.
- M1 (pull request 19) and M2 (pull request 20, on top of 19) are open on `main` and already merged into this branch.
  Until they are on `main`, `bun run init-project --check` lists their files as core edits. That is expected; the
  comparison with `feat/admin-display-name` shows only files a project may change.
- Browser checks are done (PLAN, log): both areas, offline use and sending afterwards, refused work, a session that ended,
  two officers on one phone, photos, a recording, printing, and deleting reports. The microphone and
  speech recognition were replaced by made-up input. Not checked: real phones.

## Next

1. After pull requests 19 and 20 are merged (19 first): `bun run sync-main`.
2. Real phones (PLAN 6.2).
3. Push, deploy, or release when the user asks. R2 must be enabled on the Cloudflare account.

## Good to know

- Worktree: `/Users/fadlee/Projects/websiap-starterkit-posjaga`. Old app: `/Users/fadlee/Projects/darsya-satpam`, read only.
- Local accounts in this worktree: `admin` (the password in `AGENTS.md`), officers `budi` (PIN 904173) and `agus`
  (PIN 628471). Local data only.
- Offline checks: stop the preview server instead of emulating; run the preview on the port that already has location
  permission in ego-browser (5198).
- The default icon is `public/favicon.ico`, drawn from `docs/posjaga/icon.svg`. An installable app needs the icon uploaded
  in "Logo & aplikasi"; `docs/posjaga/icon.png` is ready for it.
- Location, microphone, and camera open permission prompts of the browser. ego-browser hands control to the user at a
  prompt, so allow location and microphone for the dev address before a check that uses them.
- The service worker is for production builds only: offline checks need `bun run preview`, not `bun run dev`. Do not run
  both at the same time.
- The starter's users page writes "Member" where the project says "Petugas": its labels do not read `roleLabels`. A
  change for `main`, not made.
