// `bun run release [--dry-run]`: tag new releases of `usecase/*` branches, interactively. The tag starts the build:
// .github/workflows/release.yml (and scripts/release.ts) only run on a pushed tag `<usecase>/v<MAJOR.MINOR.PATCH>`.
//
//   1. fetch origin; list the usecases whose `origin/usecase/<name>` has commits after its latest tag, or no tag yet;
//   2. pick one or more, then patch, minor or major for each (a first release starts from 0.0.0);
//      show the release notes that commit has for the version (scripts/lib/release-notes.ts), and ask when an app of
//      the installer (src/project/installer.json) has none;
//   3. confirm the summary; then, one tag at a time: a lightweight tag on the tip of `origin/usecase/<name>`, push only
//      that tag, and check that the remote tag points at that commit.
//
// It tags what is on origin, never a local branch, so it runs from any branch and leaves the checkout alone. Tags are
// pushed one by one: GitHub starts no workflow for a push of more than three tags. An existing remote tag is never
// moved, and no GitHub Release is published (AGENTS.md, "Releasing a project branch"). --dry-run stops at the summary.
import { spawnSync } from 'node:child_process'
import { cancel, confirm, intro, isCancel, log, multiselect, note, outro, select } from '@clack/prompts'
import { missingNotes, releaseNotes, RELEASE_NOTES_FILE } from './lib/release-notes'

type Version = [number, number, number]
type Bump = 'patch' | 'minor' | 'major'
type Usecase = { name: string, commit: string, latest?: { version: Version, commit: string }, count: number, subjects: string[], unpushed: number }

const dryRun = process.argv.includes('--dry-run')
const TAG = /^refs\/tags\/([a-z0-9][a-z0-9-]*)\/v(\d+)\.(\d+)\.(\d+)$/

function git(args: string[], options: { allowFail?: boolean, inherit?: boolean } = {}): string {
  const result = spawnSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', options.inherit ? 'inherit' : 'pipe'] })
  if (result.status !== 0 && !options.allowFail) fail(`git ${args.join(' ')} failed:\n${result.stderr ?? ''}`.trim())
  return result.status === 0 ? result.stdout.trim() : ''
}

function fail(message: string): never {
  cancel(message)
  process.exit(1)
}

function stopIfCancelled<T>(value: T): Exclude<T, symbol> {
  if (isCancel(value)) { cancel('Cancelled.'); process.exit(0) }
  return value as Exclude<T, symbol>
}

const show = (version: Version) => version.join('.')
const compare = (a: Version, b: Version) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
const bump = ([major, minor, patch]: Version, kind: Bump): Version =>
  kind === 'major' ? [major + 1, 0, 0] : kind === 'minor' ? [major, minor + 1, 0] : [major, minor, patch + 1]
const lines = (text: string) => text ? text.split('\n') : []
const short = (commit: string) => commit.slice(0, 7)

/** Remote release tags, latest per usecase. ls-remote lists annotated tags twice; `^{}` is the commit they point at. */
function latestTags(): Map<string, { version: Version, commit: string }> {
  const commits = new Map<string, string>()
  for (const line of lines(git(['ls-remote', '--tags', 'origin']))) {
    const [commit, ref] = line.split('\t') as [string, string]
    const peeled = ref.endsWith('^{}')
    const name = peeled ? ref.slice(0, -3) : ref
    if (peeled || !commits.has(name)) commits.set(name, commit)
  }
  const latest = new Map<string, { version: Version, commit: string }>()
  for (const [ref, commit] of commits) {
    const match = TAG.exec(ref)
    if (!match) continue
    const version = [Number(match[2]), Number(match[3]), Number(match[4])] as Version
    const current = latest.get(match[1]!)
    if (!current || compare(version, current.version) > 0) latest.set(match[1]!, { version, commit })
  }
  return latest
}

function usecases(): Usecase[] {
  const tags = latestTags()
  return lines(git(['for-each-ref', '--format=%(refname:strip=4) %(objectname)', 'refs/remotes/origin/usecase/'])).map((line) => {
    const [name, commit] = line.split(' ') as [string, string]
    const latest = tags.get(name)
    // A tag on a commit that `git fetch` did not bring (no longer on the branch) is fetched by its id.
    if (latest && spawnSync('git', ['cat-file', '-e', `${latest.commit}^{commit}`]).status !== 0) {
      git(['fetch', '--quiet', 'origin', latest.commit])
    }
    const range = latest ? `${latest.commit}..${commit}` : commit
    const local = git(['rev-parse', '-q', '--verify', `refs/heads/usecase/${name}`], { allowFail: true })
    return {
      name, commit, latest,
      count: Number(git(['rev-list', '--count', range])),
      // First parent only: a merge of main (`bun run sync-main`) shows as one line.
      subjects: lines(git(['log', '--first-parent', '-n', '10', '--format=%h %s', range])),
      unpushed: local ? Number(git(['rev-list', '--count', `${commit}..${local}`])) : 0,
    }
  })
}

/** The notes for `version` in the commit to tag. A mistake in the file stops here: the build would refuse it after the tag. */
function notesAt(usecase: Usecase, version: string): string | null {
  try {
    return releaseNotes(git(['show', `${usecase.commit}:${RELEASE_NOTES_FILE}`], { allowFail: true }), version)
  } catch (error) {
    return fail(`${usecase.name} (${short(usecase.commit)}): ${(error as Error).message}`)
  }
}

function actionsUrl(): string | undefined {
  const match = /github\.com[:/](.+?)(?:\.git)?$/.exec(git(['remote', 'get-url', 'origin']))
  return match ? `https://github.com/${match[1]}/actions/workflows/release.yml` : undefined
}

intro(dryRun ? 'Release a usecase (dry run)' : 'Release a usecase')
log.step('Fetching origin...')
git(['fetch', '--quiet', 'origin'], { inherit: true })

const changed = usecases().filter(usecase => usecase.count > 0 || !usecase.latest)
if (!changed.length) { outro('No usecase has changes since its latest release.'); process.exit(0) }

const picked = stopIfCancelled(await multiselect({
  message: 'Which usecases to release? (space to pick, enter to go on)',
  required: true,
  options: changed.map(usecase => ({
    value: usecase,
    // In the label, not a hint: clack shows a hint only on the focused option.
    label: `${usecase.name} (${[
      usecase.latest ? `v${show(usecase.latest.version)}, ${usecase.count} commit(s) since` : 'never released',
      usecase.unpushed ? `${usecase.unpushed} local commit(s) not pushed, left out` : '',
    ].filter(Boolean).join('; ')})`,
  })),
}))

const plan: { usecase: Usecase, tag: string }[] = []
for (const usecase of picked) {
  const from: Version = usecase.latest?.version ?? [0, 0, 0]
  note(usecase.subjects.join('\n') + (usecase.count > usecase.subjects.length ? `\n... ${usecase.count - usecase.subjects.length} more` : ''),
    `${usecase.name}: ${usecase.latest ? `v${show(from)} → ${short(usecase.commit)}` : `first release, ${short(usecase.commit)}`}`)
  const kind = stopIfCancelled(await select<Bump>({
    message: `${usecase.name}: which version?`,
    initialValue: usecase.latest ? 'patch' : 'minor',
    options: (['patch', 'minor', 'major'] as const).map(kind => ({ value: kind, label: `${kind} → ${show(bump(from, kind))}` })),
  }))
  const version = show(bump(from, kind))
  const notes = notesAt(usecase, version)
  if (notes) note(notes, `${usecase.name}: release notes for ${version}`)
  // Only the installer shows notes: an app it does not list needs none.
  else if (git(['ls-tree', '--name-only', usecase.commit, 'src/project/installer.json'])) {
    log.warn(`${usecase.name} (${short(usecase.commit)}): ${missingNotes(version)}`)
    if (!dryRun && !stopIfCancelled(await confirm({ message: `${usecase.name}: release ${version} without notes?`, initialValue: false }))) { cancel('Nothing pushed.'); process.exit(0) }
  }
  plan.push({ usecase, tag: `${usecase.name}/v${version}` })
}

// A remote tag is never moved; a local one is reused only when it already points at the same commit.
for (const { usecase, tag } of plan) {
  if (git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`])) fail(`${tag} already exists on origin. Pick another version.`)
  const local = git(['rev-parse', '-q', '--verify', `refs/tags/${tag}^{commit}`], { allowFail: true })
  if (local && local !== usecase.commit) fail(`A local tag ${tag} points at ${short(local)}, not ${short(usecase.commit)}. Delete it (git tag -d ${tag}) and run again.`)
}

note(plan.map(({ usecase, tag }) => `${tag}  →  ${short(usecase.commit)}  (origin/usecase/${usecase.name})`).join('\n'), 'Tags to push')
if (dryRun) { outro('Dry run: no tag was created or pushed.'); process.exit(0) }
if (!stopIfCancelled(await confirm({ message: `Create and push ${plan.length} tag(s)?`, initialValue: false }))) { cancel('Nothing pushed.'); process.exit(0) }

const pushed: string[] = []
for (const { usecase, tag } of plan) {
  const done = pushed.length ? `\nPushed already: ${pushed.join(', ')}` : ''
  if (!git(['rev-parse', '-q', '--verify', `refs/tags/${tag}`], { allowFail: true })) git(['tag', tag, usecase.commit])
  const push = spawnSync('git', ['push', 'origin', `refs/tags/${tag}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (push.status !== 0) fail(`Pushing ${tag} failed:\n${push.stderr.trim()}${done}`)
  const remote = git(['ls-remote', 'origin', `refs/tags/${tag}`]).split('\t')[0]
  if (remote !== usecase.commit) fail(`origin/${tag} points at ${remote || 'nothing'}, not ${usecase.commit}. Check it before going on.${done}`)
  pushed.push(tag)
  log.success(`${tag} → ${short(usecase.commit)}`)
}

const url = actionsUrl()
outro(`Pushed ${pushed.length} tag(s).${url ? ` Builds: ${url}` : ''}`)
