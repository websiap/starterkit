#!/usr/bin/env bash
# `bun run sync-upstream [ref]` (or `bun run sync-main [ref]`): merge the starter into the current project, then verify.
# The starter is upstream/main in a project's own repository, origin/main on a `usecase/*` branch of the starter's
# repository (scripts/lib/upstream.ts); pass a ref to merge another one.
# `bun run sync-upstream --verify [ref]`: only verify, e.g. after resolving the conflicts of a merge this script stopped on.
# Verify = install dependencies, project identity and no edited file from the starter (scripts/init-project.mjs --check),
# typecheck, tests.
# A conflict in bun.lock alone is solved here (scripts/lib/merge-lockfile.sh).
# Turns on git rerere for this repo, so a conflict resolved once is resolved the same way the next time.
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/lib/merge-lockfile.sh

fail() { echo "$1" >&2; exit 1; }
verify() {
  bun install --frozen-lockfile
  bun scripts/init-project.mjs --check --base "$1"
  bun run check
  bun run test
}

if [ "${1:-}" = "--verify" ]; then verify "${2:-$(bun scripts/starter.ts ref)}"; exit; fi

ref="${1:-$(bun scripts/starter.ts ref)}"
branch="$(git branch --show-current)"
[ -n "$branch" ] || fail "Not on a branch."
! bun scripts/starter.ts is-main || fail "This is the starter's main. Check out the project branch, or work in the project's own repository."
git diff --quiet && git diff --cached --quiet || fail "Commit or stash your changes first."

git config rerere.enabled true
git config rerere.autoUpdate true
remote="$(bun scripts/starter.ts remote "$ref")"
[ -z "$remote" ] || git fetch "$remote" "${ref#"$remote"/}"
bun scripts/starter.ts check-ref "$ref"

if git merge --no-edit "$ref" || merge_lockfile .; then
  verify "$ref"
else
  cat >&2 <<MSG

The merge of $ref into $branch stopped on conflicts (files listed above; rerere already applied any resolution it remembers).
Keep the project's names: the class alias in src/durable-objects.ts, and "name", class_name, and the v1 migration in wrangler.jsonc.
Take the starter's version of every other file; the project's changes belong in src/project/ and its own plugins.
Then: git add <files> && git commit --no-edit && bun run sync-upstream --verify $ref
To give up: git merge --abort
MSG
  exit 1
fi
