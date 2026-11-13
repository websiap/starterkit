#!/usr/bin/env bash
# `bun run sync-main [ref]`: merge the starter (default origin/main) into the current project branch, then verify.
# `bun run sync-main --verify`: only verify, e.g. after resolving the conflicts of a merge this script stopped on.
# Verify = project identity (scripts/init-project.mjs --check), typecheck, tests.
# Turns on git rerere for this repo, so a conflict resolved once on one branch is resolved the same way on the others.
set -euo pipefail
cd "$(dirname "$0")/.."

fail() { echo "$1" >&2; exit 1; }
verify() {
  bun scripts/init-project.mjs --check
  bun run check
  bun run test
}

if [ "${1:-}" = "--verify" ]; then verify; exit; fi

ref="${1:-origin/main}"
branch="$(git branch --show-current)"
[ -n "$branch" ] || fail "Not on a branch."
[ "$branch" != "main" ] || fail "This is main. Check out the project branch to sync."
git diff --quiet && git diff --cached --quiet || fail "Commit or stash your changes first."

git config rerere.enabled true
git config rerere.autoUpdate true
case "$ref" in origin/*) git fetch origin "${ref#origin/}" ;; esac

if git merge --no-edit "$ref"; then
  verify
else
  cat >&2 <<EOF

The merge of $ref into $branch stopped on conflicts (files listed above; rerere already applied any resolution it remembers).
Keep the project's names: the class alias in src/durable-objects.ts, and "name", class_name, and the v1 migration in wrangler.jsonc.
Then: git add <files> && git commit --no-edit && bun run sync-main --verify
To give up: git merge --abort
EOF
  exit 1
fi
