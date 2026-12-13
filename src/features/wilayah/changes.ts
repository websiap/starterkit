// The data changelog (docs/wilayah/SPEC.md, "Data changelog"): what changed between two builds, kept as one committed
// entry per data version in scripts/wilayah/changelog/, and the public files made from those entries. Pure: the build
// script reads and writes the files.
import type { Counts } from './generate'

/** Every region of a build: code → name, and the postal code of a desa. */
export type Snapshot = Map<string, { name: string; postal?: string }>

export type Diff = {
  added: [code: string, name: string][]
  removed: [code: string, name: string][]
  renamed: [code: string, before: string, after: string][]
  postal: [code: string, before: string, after: string][]
}

export type ChangeEntry = {
  version: string
  /** The version this entry is compared with; null for the first published version (empty lists). */
  previous: string | null
  source_edited: Record<'wilayah' | 'wilayah_kodepos', string | null>
  source_commits: Record<'wilayah' | 'wilayah_kodepos', string>
  counts: Counts
  /**
   * Provinsi and kabupaten/kota whose area or population changed (or that got or lost them), `[code, name]`. Absent
   * in entries from before `stats.json` existed.
   */
  stats?: [code: string, name: string][]
} & Diff

/** The summary of an entry in `changes.json`: the lists replaced by their lengths. */
export type ChangeSummary = Omit<ChangeEntry, keyof Diff | 'stats'> & { changes: Record<keyof Diff, number> & { stats?: number } }

export const VERSION = /^\d{8}-[0-9a-f]{8}$/

const LIST_FILE = /^(provinces\.json|regencies\/|districts\/|villages\/)/

/** The snapshot of a build from its list files (`[path, body]`, other paths ignored). */
export function snapshotOf(files: Iterable<[path: string, body: string]>): Snapshot {
  const snapshot: Snapshot = new Map()
  for (const [path, body] of files) {
    if (!LIST_FILE.test(path)) continue
    for (const { code, name, postal_code } of (JSON.parse(body) as { data: { code: string; name: string; postal_code?: string }[] }).data) {
      snapshot.set(code, postal_code === undefined ? { name } : { name, postal: postal_code })
    }
  }
  return snapshot
}

const byCode = <T extends string[]>(rows: T[]) => rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))

/** Codes added and removed, names changed, and desa postal codes changed, each sorted by code. */
export function diffSnapshots(before: Snapshot, after: Snapshot): Diff {
  const added: Diff['added'] = []
  const renamed: Diff['renamed'] = []
  const postal: Diff['postal'] = []
  for (const [code, now] of after) {
    const then = before.get(code)
    if (!then) { added.push([code, now.name]); continue }
    if (then.name !== now.name) renamed.push([code, then.name, now.name])
    if (then.postal !== undefined && now.postal !== undefined && then.postal !== now.postal) postal.push([code, then.postal, now.postal])
  }
  const removed: Diff['removed'] = [...before].filter(([code]) => !after.has(code)).map(([code, { name }]) => [code, name])
  return { added: byCode(added), removed: byCode(removed), renamed: byCode(renamed), postal: byCode(postal) }
}

/** Each provinsi and kabupaten/kota of a build's `stats.json` (other paths ignored): its name and figures. */
export function statsSnapshotOf(files: Iterable<[path: string, body: string]>): Map<string, { name: string; figures: string }> {
  const snapshot = new Map<string, { name: string; figures: string }>()
  for (const [path, body] of files) {
    if (path !== 'stats.json') continue
    for (const [code, name, ...figures] of (JSON.parse(body) as { data: [string, string, ...unknown[]][] }).data) {
      snapshot.set(code, { name, figures: JSON.stringify(figures) })
    }
  }
  return snapshot
}

/** The regions whose figures differ between two `statsSnapshotOf` results, sorted by code. */
export function diffStats(before: Map<string, { name: string; figures: string }>, after: Map<string, { name: string; figures: string }>) {
  const changed: [string, string][] = []
  for (const code of new Set([...before.keys(), ...after.keys()])) {
    const then = before.get(code)
    const now = after.get(code)
    if (then?.figures !== now?.figures) changed.push([code, (now ?? then)!.name])
  }
  return byCode(changed)
}

export const isEmpty = (diff: Diff) => !diff.added.length && !diff.removed.length && !diff.renamed.length && !diff.postal.length

/**
 * The public files of the changelog: `changes.json` (every version, newest first, with the number of changes) and
 * `changes/{version}.json` (one entry in full). Refuses a malformed or repeated version.
 */
export function changelogFiles(entries: ChangeEntry[]): Map<string, string> {
  const seen = new Set<string>()
  for (const { version } of entries) {
    if (!VERSION.test(version)) throw new Error(`Versi changelog tidak valid: ${version}`)
    if (seen.has(version)) throw new Error(`Versi changelog muncul dua kali: ${version}`)
    seen.add(version)
  }
  const sorted = [...entries].sort((a, b) => (a.version < b.version ? 1 : a.version > b.version ? -1 : 0))
  const files = new Map<string, string>()
  const put = (path: string, value: unknown) => files.set(path, JSON.stringify(value) + '\n')
  put('changes.json', { data: sorted.map(summaryOf) })
  for (const entry of sorted) put(`changes/${entry.version}.json`, entry)
  return files
}

export function summaryOf({ added, removed, renamed, postal, stats, ...rest }: ChangeEntry): ChangeSummary {
  return {
    ...rest,
    changes: {
      added: added.length, removed: removed.length, renamed: renamed.length, postal: postal.length,
      ...(stats ? { stats: stats.length } : {}),
    },
  }
}
