---
name: websiap-sync-upstream
description: Merge the latest websiap starter into a project (its own repository or a usecase branch), resolve conflicts the project's way, and verify. Use when the user asks to sync, update, or pull the starter, or when the weekly sync pull request or issue needs attention.
---

# Take starter changes into a project

## When to use

- The user asks to update the project from the starter.
- The weekly `sync-upstream` workflow opened an issue (conflict or failure), or its pull request needs review.
- A project needs a starter change just merged on the starter's `main` ("needs main first").

## Where the starter comes from

`scripts/lib/upstream.ts` picks the ref: `upstream/main` when the repository has an `upstream` remote (a project in its own repository), else `origin/main` (a `usecase/*` branch in the starter's repository), else `main`. `bun scripts/starter.ts ref` prints it.

A fresh `git clone` of a project has no `upstream` remote, so the ref falls back to the project's own `origin/main`. `sync-upstream` and `init-project --check` refuse that ref (`bun scripts/starter.ts check-ref <ref>`: the starter's Worker is named `starter`) and print the fix: add the remote once per clone, `git remote add upstream https://github.com/websiap/starterkit.git`.

## Commands

On the project's branch, with a clean working tree:

```sh
bun run sync-upstream          # merges the starter ref; `bun run sync-upstream <ref>` for another
```

It fetches, merges, installs, checks names and core edits (`init-project --check`), typechecks, and runs the tests. It turns on `git rerere`, so a conflict resolved once is resolved the same way next time. `bun run sync-main` is the same script (the old name, kept for usecase branches).

## On a conflict

A conflict in `bun.lock` alone is solved by the script (it remakes the file from the project's own). For any other: keep the project's names: the alias in `src/durable-objects.ts`; `name`, `class_name`, and the v1 migration in `wrangler.jsonc`. Keep the project's own files and features. Take the starter's version everywhere else. Then:

```sh
git add <files> && git commit --no-edit
bun run sync-upstream --verify <ref>
```

Or give up with `git merge --abort`.

## The weekly workflow (own repository)

`.github/workflows/sync-upstream.yml` runs on Mondays and by hand. When the merge is clean and passes, it opens a pull request from `sync-upstream/<sha>`; otherwise an issue with the log. The repository variable `STARTER_URL` overrides the starter's URL. A pull request opened by the workflow's token starts no other workflow: close and reopen it to run CI.

## Rules

- Never resolve a conflict by editing a starter file the project may not edit; if the project needs a different behaviour, it needs a filter or slot made on the starter first.
- A failing core-edits check means a starter file was changed in the project: move the change to `src/project/`, a plugin, or a filter.
- Never rename `Db` in the source, the Durable Object class, or `main`.
- Do not push the merge or merge the pull request unless the user asked for it.

## Done when

`bun run sync-upstream --verify` passes (it runs install, `init-project --check`, `check`, and `test`), and the merge commit is on the project's branch.
