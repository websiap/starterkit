# Sourced by scripts/check-branches.sh and scripts/sync-main.sh.
# merge_lockfile <tree>: when a stopped merge conflicts in bun.lock and nowhere else, finish it. The lockfile is made,
# not written: start from the project's own, and let bun bring it in line with the merged package.json, so the
# project's other packages keep their versions. Any other conflict is left for a person (returns 1, changes nothing).
merge_lockfile() {
  [ "$(git -C "$1" diff --name-only --diff-filter=U)" = bun.lock ] || return 1
  git -C "$1" checkout --ours -- bun.lock || return 1
  if ! (cd "$1" && bun install --lockfile-only --ignore-scripts); then
    git -C "$1" checkout --merge -- bun.lock # the conflict again, as git left it
    return 1
  fi
  git -C "$1" add bun.lock && git -C "$1" commit --no-edit --cleanup=strip
}
