// Builds the connector's installable zip into public/connector/jagawp-connector.zip, a static asset outside the Worker
// (SPEC section 13). Runs after `bun install` and before `dev` and `build` (package.json), so the file is not committed.
// `postinstall` is the one that reaches a release: the starter's scripts/release.ts calls `vite build` itself, without
// `prebuild`, after the Release workflow's `bun install` in a clean checkout.
// The zip holds the plugin folder without tests/ and this script. Every entry has the same date, so the same source
// gives the same bytes.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'

const SOURCE = fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '')
const OUT = join(SOURCE, '../../public/connector/jagawp-connector.zip')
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

const locals: Buffer[] = []
const centrals: Buffer[] = []
let offset = 0
for (const path of files(SOURCE)) {
  const name = Buffer.from(`${FOLDER}/${relative(SOURCE, path).split('\\').join('/')}`)
  const data = readFileSync(path)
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

mkdirSync(join(OUT, '..'), { recursive: true })
writeFileSync(OUT, Buffer.concat([...locals, directory, end]))
console.log(`connector: ${relative(process.cwd(), OUT)} (${centrals.length / 2} files)`)
