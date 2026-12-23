#!/usr/bin/env bash
# One block per project: sync with origin, uncommitted files, last tag, commits newer than its handoff, and what the
# handoff says is next. Reads the usecase worktrees of the starter; pass folders to read those projects instead (a
# project in its own repository, or a few worktrees). Read-only: run `git fetch` first when origin may have moved.
set -euo pipefail

starter=$(git -C "$(dirname "$0")" worktree list --porcelain | sed -n '1s/^worktree //p')
if (($#)); then
  folders=("$@")
else
  mapfile -t folders < <(git -C "$starter" worktree list --porcelain | sed -n 's/^worktree //p' | tail -n +2)
fi

for folder in "${folders[@]}"; do
  branch=$(git -C "$folder" branch --show-current)
  sync=$(git -C "$folder" status -sb | sed -n '1s/.*\[\(.*\)\]$/\1/p')
  changed=$(git -C "$folder" status --short | wc -l)
  tag=$(git -C "$folder" describe --tags --abbrev=0 --match "${branch#usecase/}/v*" --match 'v[0-9]*' 2>/dev/null || true)
  echo "=== ${branch:-detached} | $folder"
  echo "origin: ${sync:-in step or no upstream} | uncommitted files: $changed | last tag: ${tag:-none}"

  # The starter's commits, merged into the project, do not make a handoff old.
  base=$(git -C "$folder" rev-parse -q --verify upstream/main || git -C "$folder" rev-parse -q --verify origin/main || true)
  found=
  for handoff in "$folder"/docs/*/HANDOFF.md; do
    file=${handoff#"$folder"/}
    # docs/<topic>/HANDOFF.md of the starter itself is in every project.
    [[ -e $handoff && ! -e $starter/$file ]] || continue
    found=1
    written=$(git -C "$folder" log -1 --format=%H -- "$file")
    if [[ -n $written ]]; then
      newer=$(git -C "$folder" rev-list --count --no-merges "$written..HEAD" ${base:+--not "$base"})
      echo "$file: written $(git -C "$folder" log -1 --format=%cs "$written"), $newer project commits since"
    else
      echo "$file: not committed"
    fi
    next=$(awk '/^## /{on=tolower($0)~/next|resume|open items|open questions/} on&&NF' "$handoff" | cut -c1-240 | sed -n '1,8p')
    echo "${next:-(no section about what is next: read the file)}"
  done
  [[ -n $found ]] || echo "(no handoff)"
  echo
done
