# 0001: Projects extend the starter through plugins, never by editing it

Date: 2026-11-16. Status: accepted; implemented on `spike/plugin-rpc`, piloted on `usecase/resto` (`migrate/resto`). Reference: [docs/plugins/SPEC.md](../plugins/SPEC.md).

## Context

`main` is a starter. Eight `usecase/*` branches are projects built on it, and each merges `main` to get fixes and features. Before this decision, a project added a feature by editing starter files:

- its `Db` methods and `METHOD_KINDS` in `src/server/db.ts`;
- its migrations in `src/server/migrations.ts`;
- its sidebar entries in `src/app.tsx` and `src/admin.tsx`;
- its header in `src/ui/Shell.tsx`, `APP_NAME` in `src/app.config.ts`;
- and, when needed, functions inside `src/features/auth/`.

Every branch edited the same lines, so every change to those files on `main` conflicted on every branch. When `bun run check-branches` first ran (2026-11-16), merging the restructured `main` conflicted in 6 to 43 files per branch.

The owner knows WordPress, where a site never edits core. It adds plugins, uses filters and actions, sets `wp-config.php`, and styles with a child theme. Core updates then apply cleanly.

## Decision

A project branch never edits a file that comes from `main`, except a short list of shared files (`wrangler.jsonc`, `package.json`, `bun.lock`, `README.md`, `src/durable-objects.ts`, `.dev.vars.example`, `public/favicon.ico`, `.gitignore`). Instead:

1. **Every feature is a plugin**, the starter's own included: `src/features/<name>/plugin.ts` declares its migrations, its `Db` RPC methods (`read`/`write`, installed on the prototype, typed by declaration merging), its short-lived tables, its filters, and its Durable Object hooks (`init`, `fetch`). `client.ts` declares sidebar entries and top-bar components. Routes and pages live in the plugin's `routes/` folder. Nothing lists the plugins: the build finds them.
2. **Filters and slots** let a plugin or the project change what the starter computes or shows. There are three filters and two slots (the top bar and `<head>`). Each was added because a branch needed it, with the old behaviour as its default. More are added the same way, never in advance.
3. **`src/project/`** holds the project's choices: name, disabled plugins, sidebar changes, setting defaults, its filters, head additions, test helpers, and binding types. `main` never has this folder, so merges never touch it.
4. **The rule is enforced**:
   - `init-project --check` fails on an edited starter file, and `sync-main` runs it after every merge;
   - `check-branches` runs every project against a candidate `main` before it is pushed.

## Alternatives considered

- **Keep editing starter files and resolve conflicts, helped by `git rerere`.** That was the situation before this decision. rerere replays a resolution, but every new change to the shared lines still conflicts, on every branch.
- **Publish the starter as a package that projects depend on.** Projects would get a clean boundary, but they could no longer change the starter's routes, pages, and layout in place, and every starter fix would need a release. The starter is small and changes often, so branches plus plugins keep it one codebase.
- **A general hook system (an action or filter at every step).** It is flexible but hard to type, and it invites hooks nobody uses. Typed filters and slots added on demand keep the surface small and each one tested.
- **Configuration only (`config.ts` switches for every option).** It covers turning features off and renaming, but not adding tables, routes, and RPC methods, which every project does.

## Consequences

- A merge from `main` conflicts only in the shared files, which projects change in different places (names, dependencies, the README block at the top).
- A project that needs a change the starter does not allow must make it on `main` first (a new filter, slot, hook, or export) and then sync. This is slower for one project, but every project gets the change.
- Shared tests must pass on every project: they check only the starter's parts (`STARTER_PLUGINS`), never exact lists.
- `Db` method names are global, so a project plugin prefixes its methods with its name.
- A disabled plugin's migrations still run and its tables stay in backups, because databases keep their history.
- Existing branches must be migrated once. The recipe and the upgrade test are in the spec; resto, cms, catatbareng, qris-bridge, infaqlink, ai-agent-meal-helper, and absensi are done, one remains.
- Plugins share one database and are not isolated from each other. That is accepted for small apps on one Durable Object.
