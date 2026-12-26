---
name: websiap-release
description: Tag a release of a websiap project, either a project in its own repository (tag v<version>) or a usecase branch of the starter (tag <project>/v<version>, built by the installer workflow). Use when the user asks to release, tag, or publish a version (rilis). Never deploys or publishes a GitHub Release unless asked.
---

# Release a project

A release is a lightweight Git tag on a pushed commit. Which tag depends on where the project lives. "Release" or "rilis" never implies a deploy or a GitHub Release: do those only when the user asks for them by name.

## When to use

- PLAN's last phase, or whenever the user asks for a release.

## Before tagging (both cases)

1. Confirm the repository, the branch, and the exact commit; check that the commit is pushed (`git fetch origin` and compare).
2. `bun run check` and `bun run test` pass on that commit.
3. List the existing remote tags (`git ls-remote --tags origin`) and GitHub Releases; pick the next version (patch, minor, or major from the change). Never move or delete an existing remote tag without asking.

## A project in its own repository

How to tell: `git remote` lists `upstream`, and `bun scripts/starter.ts ref` prints `upstream/main`.

```sh
git tag v0.1.0 <commit>
git push origin refs/tags/v0.1.0
git ls-remote --tags origin v0.1.0   # must show <commit>
```

The starter's `release.yml` ignores a bare `v<version>` tag; such a project has no installer package unless it adds its own workflow.

## A usecase branch of the starter

- The tag is `<project>/v<version>` (`usecase/event` 0.1.0 → `event/v0.1.0`), even for the first release; it starts `.github/workflows/release.yml`, which builds the installer package from a commit on `origin/usecase/<project>`.
- For the installer catalog, `src/project/installer.json` at that commit needs a non-empty `title` and an Indonesian `description`. Such an app also needs release notes: without them the build and `bun run release` stop. One without `installer.json` does not.
- Write the notes while preparing the release and commit them with it: a section for the new version at the top of `src/project/release-notes.md`. Plain Indonesian text (no HTML or Markdown markup), at most 2000 characters, in words a user of the app understands: what they can do now or what works again, not file names, refactors, or commit subjects.

```md
## 0.3.1
Perbaikan untuk halaman pesanan.
- Pesanan lama kini bisa dicari dari nama pelanggan.
- Tombol cetak berfungsi lagi di ponsel.
```

- Build the package first. In the ZIP's `release.json`, check `title`, `description`, and that `notes` is the text of this version (the build stops when the section is missing or empty):

```sh
RELEASE_USECASE=<project> RELEASE_VERSION=<version> bun scripts/release.ts
```

- When you ask the user for permission to release (tag), show the exact text of this version's notes in the message of that question: it is what the catalog will show. If the text changes afterwards, show it again.
- `bun run release` does the tagging interactively (it needs a terminal; `--dry-run` stops before tagging), shows the notes of the commit, and refuses when they are missing. An agent tags by hand: one tag per push (GitHub starts no workflow for a push of more than three tags), then `git ls-remote --tags origin <project>/v<version>`.

## Rules

- Push only the new tag, never `--tags`.
- After an interrupted push, inspect the remote before retrying: cancelling does not prove nothing happened.
- Deploying the Worker or publishing a GitHub Release needs an explicit request.

## Done when

- The remote tag points to the intended commit.
- PLAN's release phase is ticked, the progress log names the tag, and the handoff is rewritten.
