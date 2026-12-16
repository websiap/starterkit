---
name: websiap-new-project
description: Start a new app on the websiap starter in its own Git repository, with the starter as its upstream remote and the spec, plan, handoff, and prototype documents ready to fill. Use when the user wants a new project, app, or usecase built on the starter.
---

# Start a new project

A project lives in its own repository. The starter is its `upstream` remote; the project's own remote is `origin`. Why: `docs/decisions/0003-projects-in-their-own-repositories.md`.

## When to use

- The user asks for a new app, project, or usecase on the starter.
- Not for an existing `usecase/*` branch: it stays a branch (`AGENTS.md`, "Merging the starter").

## Before you start

1. Ask for, or agree on: the folder, the Worker name (lowercase, digits, hyphens; never `starter`), the app name shown to users, and the URL of the project's empty repository (optional).
2. The Worker name becomes the Durable Object class name (`my-app` → `MyAppDb`) and the local data folder. After the first deploy it never changes without a `renamed_classes` migration, so settle it now.
3. Run from a clean checkout of the starter (or pass `--from <starter URL or path>`).

## Commands

```sh
bun run new-project ../my-app my-app --app-name "My App" --origin git@github.com:<owner>/my-app.git
```

It clones the starter's `main` into the folder (which must not exist), with the remote named `upstream`, installs, runs `init-project`, copies the templates into `AGENTS.project.md` and `docs/<worker>/`, runs `init-project --check`, `check`, and `test`, and makes the first commit on `main`. With `--origin` it adds that remote and pushes `main`.

When a step fails, the script says which; fix it in the new folder and finish the remaining steps by hand (the list is at the top of `scripts/new-project.ts`).

## After it runs

- `cd` into the new folder; from now on work there. Read `AGENTS.md`, then `AGENTS.project.md`.
- An app in Malay sets `locale: 'ms-MY'` in `src/project/config.ts`: the starter's own screens, errors, and emails follow. The project writes its own text in Malay.
- Starter plugins the app does not need are chosen in the spec and disabled in the plan's setup phase (`disabled: ['notes']` in `src/project/config.ts`). Keep their folders: merges from the starter would conflict.
- New secrets: `.dev.vars.example`, `secrets.required` in `wrangler.jsonc`, `src/project/env.d.ts` (README, "Start a new project", step 4).
- Next: write the spec (`websiap-spec`).

## Rules

- Never edit a starter file except the shared ones `AGENTS.md` lists; the project changes the starter through `src/project/`, its own plugins, and filters.
- Do not deploy as part of creating a project. Deploy only when the user asks (`bun run deploy`).
- Starter changes arrive with `websiap-sync-upstream`, never by copying files.

## Done when

- `bun run init-project --check`, `bun run check`, and `bun run test` pass in the new folder.
- `git remote -v` shows `upstream` (the starter) and, when given, `origin` (the project) with `main` pushed.
- `AGENTS.project.md` and `docs/<worker>/` (HANDOFF, SPEC, PLAN, prototypes) exist.
