// Builds the connector's installable zip into public/connector/jagawp-connector.zip, a static asset outside the Worker
// (SPEC section 13). Runs after `bun install` and before `dev` and `build` (package.json), so the file is not committed.
// `postinstall` is the one that reaches a release: the starter's scripts/release.ts calls `vite build` itself, without
// `prebuild`, after the Release workflow's `bun install` in a clean checkout.
// The zip holds the plugin folder without tests/ and this script. Every entry has the same date, so the same source
// gives the same bytes.
// It also writes src/features/sites/connector.json, `{version, sha256}` of that zip: the dashboard offers this version
// and puts the hash in the signed command, so a site installs only this exact file (SPEC section 10, TC-32).
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'

export const SOURCE = fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '')
const OUT = join(SOURCE, '../../public/connector/jagawp-connector.zip')
const INFO = join(SOURCE, '../../src/features/sites/connector.json')
const FOLDER = 'jagawp-connector'
const SKIP = new Set(['tests', 'build.ts'])
const DOS_DATE = (1 << 5) | 1 // 1980-01-01, the earliest a zip can say

function files(dir: string): string[] {
  return readdirSync(dir).sort().flatMap(name => {
    if (dir === SOURCE && SKIP.has(name)) return []
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

/** The plugin's files as they go in the zip: path inside the plugin folder, and content. */
export const connectorFiles = () => files(SOURCE).map(path => ({ path: relative(SOURCE, path).split('\\').join('/'), data: readFileSync(path) }))

/** The version in the main file, which must agree with its header. */
export function connectorVersion(main: string): string {
  const constant = /const JAGAWP_VERSION = '([^']+)';/.exec(main)?.[1]
  const header = /^ \* Version: (\S+)$/m.exec(main)?.[1]
  if (!constant || constant !== header) throw new Error(`connector: Version header (${header}) and JAGAWP_VERSION (${constant}) differ`)
  return constant
}

/** A zip of the plugin folder `jagawp-connector/`. */
export function zipConnector(entries: { path: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const { path, data } of entries) {
    const name = Buffer.from(`${FOLDER}/${path}`)
    const packed = deflateRawSync(data, { level: 9 })
    const crc = crc32(data)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4) // version needed
    local.writeUInt16LE(0x0800, 6) // UTF-8 names
    local.writeUInt16LE(8, 8) // deflate
    local.writeUInt16LE(0, 10) // time
    local.writeUInt16LE(DOS_DATE, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, packed)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4) // made by
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(8, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(DOS_DATE, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(packed.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += local.length + name.length + packed.length
  }
  const directory = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(centrals.length / 2, 8)
  end.writeUInt16LE(centrals.length / 2, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

export const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex')

// Run as a script (package.json), not when a test imports the functions above.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const entries = connectorFiles()
  const version = connectorVersion(entries.find(entry => entry.path === 'jagawp-connector.php')!.data.toString())
  const zip = zipConnector(entries)
  mkdirSync(join(OUT, '..'), { recursive: true })
  writeFileSync(OUT, zip)
  writeFileSync(INFO, `${JSON.stringify({ version, sha256: sha256(zip) })}\n`)
  console.log(`connector: ${relative(process.cwd(), OUT)} (${entries.length} files, version ${version})`)
}
