// `bun run wilayah:build`: turns the source files in data/wilayah/ (from `bun run wilayah:data`) into the static API
// under public/api/v1/ (docs/wilayah/SPEC.md, "Build and data updates"). Replaces the folder whole, refuses data that
// does not hold together, keeps public/ under the Free plan's asset file limit, and prints what changed against the
// previous build. The parsing and generating are src/features/wilayah/parse.ts and generate.ts (tested); this file only
// reads and writes.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { DataError, diffRegions, generate } from '../../src/features/wilayah/generate'
import { parsePostalCodes, parseRegions, SourceError } from '../../src/features/wilayah/parse'
import sources from './sources.json'

const root = join(import.meta.dirname, '..', '..')
const data = join(root, 'data', 'wilayah')
const publicDir = join(root, 'public')
const target = join(publicDir, 'api', 'v1')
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

/** `code → name` of the build now in public/api/v1, for the change summary. Empty when there is none. */
function previousNames(): Map<string, string> {
  const names = new Map<string, string>()
  const index = join(target, '_index', 'names.json')
  if (!existsSync(index)) return names
  for (const [code, name] of Object.entries(JSON.parse(readFileSync(index, 'utf8')) as Record<string, string>)) names.set(code, name)
  const villages = join(target, 'villages')
  for (const file of existsSync(villages) ? readdirSync(villages) : []) {
    const { data } = JSON.parse(readFileSync(join(villages, file), 'utf8')) as { data: { code: string; name: string }[] }
    for (const { code, name } of data) names.set(code, name)
  }
  return names
}

let generated
try {
  generated = generate({
    regions: parseRegions(read('wilayah.sql')),
    postal: parsePostalCodes(read('wilayah_kodepos.sql')),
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
const { files, version, counts } = generated

const otherPublicFiles = filesUnder(publicDir).filter(path => !path.startsWith(join('api', 'v1') + '/')).length
if (otherPublicFiles + files.size > MAX_PUBLIC_FILES) {
  fail(`${files.size} generated files + ${otherPublicFiles} other files in public/ exceed ${MAX_PUBLIC_FILES}.`)
}

const before = previousNames()
const after = new Map<string, string>()
for (const [path, body] of files) {
  if (!/^(provinces|regencies\/|districts\/|villages\/)/.test(path)) continue
  for (const { code, name } of (JSON.parse(body) as { data: { code: string; name: string }[] }).data) after.set(code, name)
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
} else {
  const { added, removed, renamed } = diffRegions(before, after)
  console.log(`Changes since the previous build: ${added.length} added, ${removed.length} removed, ${renamed.length} renamed.`)
  const show = (label: string, rows: string[][]) => {
    for (const row of rows.slice(0, 20)) console.log(`  ${label} ${row.join(' → ')}`)
    if (rows.length > 20) console.log(`  … and ${rows.length - 20} more ${label}`)
  }
  show('+', added)
  show('-', removed)
  show('~', renamed)
}
