// `bun run wilayah:data`: downloads the source files at the commits pinned in sources.json into data/wilayah/
// (gitignored) and checks each file's SHA-256, so `wilayah:build` always reads the same bytes. To move to a newer
// source release, change the commits and hashes in sources.json (docs/wilayah/SPEC.md, "Build and data updates").
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sources from './sources.json'

const root = join(import.meta.dirname, '..', '..')
const target = join(root, 'data', 'wilayah')
mkdirSync(target, { recursive: true })
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

let failed = false
for (const source of Object.values(sources)) {
  for (const [name, file] of Object.entries(source.files)) {
    const destination = join(target, name)
    if (existsSync(destination) && sha256(readFileSync(destination)) === file.sha256) {
      console.log(`ok       ${name} (already here)`)
      continue
    }
    const url = `https://raw.githubusercontent.com/${source.repository}/${source.commit}/${file.path}`
    const response = await fetch(url)
    if (!response.ok) { console.error(`failed   ${name}: HTTP ${response.status} from ${url}`); failed = true; continue }
    const bytes = new Uint8Array(await response.arrayBuffer())
    const hash = sha256(bytes)
    if (hash !== file.sha256) { console.error(`failed   ${name}: SHA-256 ${hash}, expected ${file.sha256}`); failed = true; continue }
    writeFileSync(destination, bytes)
    console.log(`fetched  ${name} (${bytes.length} bytes)`)
  }
}
if (failed) process.exit(1)
