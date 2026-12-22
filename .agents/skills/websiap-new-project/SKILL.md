---
name: websiap-new-project
description: Start a new app on the websiap starter, on a usecase branch of the starter or in its own Git repository (the user picks), with the spec, plan, handoff, and prototype documents ready to fill. Use when the user wants a new project, app, or usecase built on the starter.
---

# Start a new project

A project lives in one of two homes. They are equal choices and the user picks (`docs/decisions/0003-projects-in-their-own-repositories.md`):

- **A `usecase/<name>` branch of the starter's repository**: the owner's own products, apps for the installer catalog. Starter changes are checked and merged automatically. Public, like the starter.
- **Its own repository** (`upstream` = the starter, `origin` = the project): client projects, anything private or with its own access. Starter changes come as a weekly pull request; no installer package.

## When to use

- The user asks for a new app, project, or usecase on the starter.
- Not for a project that already has a home, even one with no code yet: work there, and do not suggest moving it.

## Before you start

1. Branch or own repository? When the user has not said, ask, with the two lines above; do not choose for them. If they cannot answer, use a branch and do not push it: it stays private until it is pushed, and can still move.
2. Agree on the Worker name (lowercase, digits, hyphens; never `starter`) and the app name shown to users; for a repository also the folder and the URL of its empty remote (optional).
3. The Worker name becomes the Durable Object class name (`my-app` → `MyAppDb`) and the local data folder. After the first deploy it never changes without a `renamed_classes` migration, so settle it now.
4. Run from a checkout of the starter (for a repository, `--from <starter URL or path>` clones another one).

## Commands

A branch:

```sh
bun run new-project --branch my-app --app-name "My App"
```

It makes `usecase/my-app` from `origin/main` in a worktree next to the main checkout (`../<main checkout>-my-app`). It does not push.

A repository:

```sh
bun run new-project ../my-app my-app --app-name "My App" --origin git@github.com:<owner>/my-app.git
```

It clones the starter's `main` into the folder (which must not exist), with the remote named `upstream`. With `--origin` it adds that remote and pushes `main` at the end.

Both then install, run `init-project`, copy the templates into `AGENTS.project.md` and `docs/<worker>/`, run `init-project --check`, `check`, and `test`, and make the first commit.

When a step fails, the script says which; fix it in the new folder and finish the remaining steps by hand (the list is at the top of `scripts/new-project.ts`).

## After it runs

- `cd` into the new folder; from now on work there. Read `AGENTS.md`, then `AGENTS.project.md`.
- An app in Malay sets `locale: 'ms-MY'` in `src/project/config.ts`: the starter's own screens, errors, and emails follow. The project writes its own text in Malay.
- Starter plugins the app does not need are chosen in the spec and disabled in the plan's setup phase (`disabled: ['notes']` in `src/project/config.ts`). Keep their folders: merges from the starter would conflict.
- New secrets: `.dev.vars.example`, `secrets.required` in `wrangler.jsonc`, `src/project/env.d.ts` (README, "Start a new project", step 4).
- Next: write the spec (`websiap-spec`).

## Rules

- Never edit a starter file except the shared ones `AGENTS.md` lists; the project changes the starter through `src/project/`, its own plugins, and filters.
- Push a `usecase/*` branch only when the user agrees: the starter's repository is public.
- Do not deploy as part of creating a project. Deploy only when the user asks (`bun run deploy`).
- Starter changes arrive with `websiap-sync-upstream`, never by copying files.

## Done when

- `bun run init-project --check`, `bun run check`, and `bun run test` pass in the new folder.
- A branch: `git worktree list` shows the new folder on `usecase/<worker>`. A repository: `git remote -v` shows `upstream` (the starter) and, when given, `origin` (the project) with `main` pushed.
- `AGENTS.project.md` and `docs/<worker>/` (HANDOFF, SPEC, PLAN, prototypes) exist.
