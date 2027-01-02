#!/usr/bin/env bash
# `bun run check-branches [branch...]`: before pushing a change to main, see what it does to every project.
# For each project branch (default: every local usecase/* branch; a remote one such as origin/usecase/resto works too), merges the current commit into a copy of the branch
# in a temporary worktree, then runs what sync-main would: the identity and core-edit check, typecheck, and tests.
# The branches themselves are never changed. Only committed changes are tested. Logs stay in the folder it prints.
# GitHub Actions runs it for every pull request to main and push to main (.github/workflows/check-branches.yml).
# CHECK_BRANCHES_PASSED=<file>: append `<branch> <merge commit>` for each branch that passed every step (the workflow
# pushes those after a push to main).
set -uo pipefail
cd "$(dirname "$0")/.."
. scripts/lib/merge-lockfile.sh

candidate="$(git rev-parse HEAD)"
label="$(git branch --show-current)"; label="${label:-${candidate:0:7}}"
if [ $# -gt 0 ]; then branches=("$@"); else
  branches=()
  while IFS= read -r branch; do branches+=("$branch"); done < <(git for-each-ref --format='%(refname:short)' refs/heads/usecase)
fi
[ ${#branches[@]} -gt 0 ] || { echo "No usecase/* branch to check." >&2; exit 1; }
git diff --quiet HEAD || echo "Note: uncommitted changes are not part of the check; it tests $label at ${candidate:0:7}."

work="$(mktemp -d "${TMPDIR:-/tmp}/check-branches.XXXXXX")"
trees=()
cleanup() { for tree in ${trees[@]+"${trees[@]}"}; do git worktree remove --force "$tree" >/dev/null 2>&1; done; git worktree prune; }
trap cleanup EXIT

summary=()
failed=0
for branch in "${branches[@]}"; do
  name="${branch//\//-}"
  tree="$work/$name"
  log="$work/$name.log"
  echo "== $branch"
  if ! git worktree add --quiet --detach "$tree" "$branch" >"$log" 2>&1; then
    summary+=("$branch|cannot check out (see $log)"); failed=1; continue
  fi
  trees+=("$tree")

  merge="merged"
  if ! git -C "$tree" merge --no-edit -m "Merge branch '$label' into ${branch#origin/}" "$candidate" >>"$log" 2>&1; then
    conflicts="$(git -C "$tree" diff --name-only --diff-filter=U)"
    if merge_lockfile "$tree" >>"$log" 2>&1; then
      merge="merged (bun.lock remade)"
    elif [ -n "$conflicts" ]; then
      git -C "$tree" merge --abort >/dev/null 2>&1
      summary+=("$branch|CONFLICT in $(echo "$conflicts" | wc -l | tr -d ' ') file(s): $(echo "$conflicts" | tr '\n' ' ')")
      failed=1; continue
    else # git rerere resolved every conflict the way it was resolved before.
      git -C "$tree" commit --no-edit >>"$log" 2>&1
      merge="merged (conflicts resolved by rerere)"
    fi
  fi

  results=("$merge")
  passed=1
  run() { # run <label> <command...>: in the worktree, output to the log
    echo "--- $1" >>"$log"
    if (cd "$tree" && "${@:2}") >>"$log" 2>&1; then results+=("$1 ok"); else results+=("$1 FAILED"); failed=1; passed=0; fi
  }
  run install bun install --frozen-lockfile
  run identity bun scripts/init-project.mjs --check --base "$candidate"
  run check bun run check
  run test bun run test
  summary+=("$branch|$(IFS=,; echo "${results[*]}" | sed 's/,/, /g')")
  if [ $passed = 1 ] && [ -n "${CHECK_BRANCHES_PASSED:-}" ]; then echo "${branch#origin/} $(git -C "$tree" rev-parse HEAD)" >>"$CHECK_BRANCHES_PASSED"; fi
  git worktree remove --force "$tree" >/dev/null 2>&1
done

echo
echo "Merging $label (${candidate:0:7}) into each project:"
for line in "${summary[@]}"; do printf '  %-32s %s\n' "${line%%|*}" "${line#*|}"; done
echo "Logs: $work"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then # in GitHub Actions: the same lines as a table on the run's page
  { echo "| Branch | Merging ${candidate:0:7} |"; echo "| --- | --- |"
    for line in "${summary[@]}"; do echo "| \`${line%%|*}\` | ${line#*|} |"; done; } >>"$GITHUB_STEP_SUMMARY"
fi
exit $failed
