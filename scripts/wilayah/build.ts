// `bun run wilayah:build`: turns the source files in data/wilayah/ (from `bun run wilayah:data`) into the static API
// under public/api/v1/ (docs/wilayah/SPEC.md, "Build and data updates"). Replaces the folder whole, refuses data that
// does not hold together, keeps public/ under the Free plan's asset file limit, and prints what changed against the
// previous build. A new data version also gets an entry in scripts/wilayah/changelog/ (committed), and every entry
// there is published as changes.json and changes/{version}.json. The parsing, generating, and diffing are
// src/features/wilayah/parse.ts, generate.ts, and changes.ts (tested); this file only reads and writes.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { changelogFiles, diffSnapshots, diffStats, isEmpty, snapshotOf, statsSnapshotOf, type ChangeEntry } from '../../src/features/wilayah/changes'
import { DataError, generate } from '../../src/features/wilayah/generate'
import { parseAreas, parsePopulation, parsePostalCodes, parseRegions, SourceError } from '../../src/features/wilayah/parse'
import sources from './sources.json'

const root = join(import.meta.dirname, '..', '..')
const data = join(root, 'data', 'wilayah')
const publicDir = join(root, 'public')
const target = join(publicDir, 'api', 'v1')
const changelog = join(import.meta.dirname, 'changelog')
// Cloudflare allows 20,000 static files per Worker version on the Free plan; keep room for everything else.
const MAX_PUBLIC_FILES = 19_000

const read = (name: string) => {
  const path = join(data, name)
  if (!existsSync(path)) fail(`Missing ${relative(root, path)}. Run \`bun run wilayah:data\` first.`)
  return readFileSync(path, 'utf8')
}

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(path => statSync(join(dir, path)).isFile())
}

/** The list files and stats.json of the build now in public/api/v1, as `[path, body]`. */
function previousFiles(): [string, string][] {
  return filesUnder(target).filter(path => /^(provinces\.json|stats\.json|(regencies|districts|villages)\/)/.test(path))
    .map(path => [path, readFileSync(join(target, path), 'utf8')])
}

let generated
try {
  generated = generate({
    regions: parseRegions(read('wilayah.sql')),
    postal: parsePostalCodes(read('wilayah_kodepos.sql')),
    areas: parseAreas(read('wilayah_luas.sql')),
    population: parsePopulation(read('wilayah_penduduk.sql')),
    sources: {
      wilayah: { repository: sources.wilayah.repository, commit: sources.wilayah.commit },
      wilayah_kodepos: { repository: sources.wilayah_kodepos.repository, commit: sources.wilayah_kodepos.commit },
    },
    licenses: { wilayah: read('wilayah.LICENSE'), wilayah_kodepos: read('wilayah_kodepos.LICENSE') },
  })
} catch (error) {
  if (error instanceof SourceError || error instanceof DataError) fail(error.message)
  throw error
}
const { files, version, counts, notes } = generated
for (const note of notes) console.log(`Note: ${note}`)

// The changelog entry of this version: compared with the build in public/api/v1 when that is another version, or the
// first entry (empty lists) when there is no entry yet and nothing older to compare with. An existing entry stays.
const previousVersion = existsSync(join(target, 'version.json'))
  ? (JSON.parse(readFileSync(join(target, 'version.json'), 'utf8')) as { version: string }).version
  : null
const previous = previousFiles()
const before = snapshotOf(previous)
const after = snapshotOf(files)
const diff = diffSnapshots(before, after)
// Without a stats.json in the previous build, every region with figures counts as changed (it got them).
const statsChanged = diffStats(statsSnapshotOf(previous), statsSnapshotOf(files))
const entryPath = join(changelog, `${version}.json`)
const versionFile = JSON.parse(files.get('version.json')!) as Pick<ChangeEntry, 'source_edited' | 'source_commits' | 'counts'>
if (!existsSync(entryPath)) {
  const compared = previousVersion !== null && previousVersion !== version
  const entry: ChangeEntry = {
    version,
    previous: compared ? previousVersion : null,
    source_edited: versionFile.source_edited,
    source_commits: versionFile.source_commits,
    counts: versionFile.counts,
    ...(compared ? diff : { added: [], removed: [], renamed: [], postal: [] }),
    stats: compared ? statsChanged : [],
  }
  mkdirSync(changelog, { recursive: true })
  writeFileSync(entryPath, JSON.stringify(entry, null, 1) + '\n')
  console.log(`Changelog: wrote ${relative(root, entryPath)}${compared ? ` (compared with ${previousVersion})` : ' (first entry)'}.`)
}
const entries = readdirSync(changelog).filter(name => name.endsWith('.json'))
  .map(name => JSON.parse(readFileSync(join(changelog, name), 'utf8')) as ChangeEntry)
try {
  for (const [path, body] of changelogFiles(entries)) files.set(path, body)
} catch (error) {
  fail((error as Error).message)
}

const otherPublicFiles = filesUnder(publicDir).filter(path => !path.startsWith(join('api', 'v1') + '/')).length
if (otherPublicFiles + files.size > MAX_PUBLIC_FILES) {
  fail(`${files.size} generated files + ${otherPublicFiles} other files in public/ exceed ${MAX_PUBLIC_FILES}.`)
}

rmSync(target, { recursive: true, force: true })
let bytes = 0
for (const [path, body] of files) {
  const destination = join(target, path)
  mkdirSync(dirname(destination), { recursive: true })
  writeFileSync(destination, body)
  bytes += Buffer.byteLength(body)
}

console.log(`Version ${version}`)
console.log(`Counts: ${counts.province} provinsi, ${counts.regency} kabupaten/kota, ${counts.district} kecamatan, ${counts.village} desa, ${counts.postal_codes} kode pos`)
console.log(`Wrote ${files.size} files (${(bytes / 1024 / 1024).toFixed(1)} MB) to ${relative(root, target)}/; public/ now has ${otherPublicFiles + files.size} files.`)
if (!before.size) {
  console.log('No previous build to compare with.')
} else if (isEmpty(diff) && !statsChanged.length) {
  console.log(`No region, name, postal code, area, or population changed since the previous build (${previousVersion}).`)
} else {
  const { added, removed, renamed, postal } = diff
  console.log(`Changes since the previous build (${previousVersion}): ${added.length} added, ${removed.length} removed, ${renamed.length} renamed, ${postal.length} postal codes changed, ${statsChanged.length} with other area or population.`)
  const show = (label: string, rows: string[][]) => {
    for (const row of rows.slice(0, 20)) console.log(`  ${label} ${row.join(' → ')}`)
    if (rows.length > 20) console.log(`  … and ${rows.length - 20} more ${label}`)
  }
  show('+', added)
  show('-', removed)
  show('~', renamed)
  show('#', postal)
  show('=', statsChanged)
}
