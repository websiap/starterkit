// `bun run wilayah:update [--check]`: looks for a newer commit of each source repository (its default branch), and when
// one changes the source files, pins it in sources.json (commit and SHA-256 hashes) and puts the files in data/wilayah/.
// A new commit that leaves the files byte for byte the same is not pinned: it would change no data. With --check it
// only reports. Then `bun run wilayah:build` (docs/wilayah/SPEC.md, "Build and data updates").
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sources from './sources.json'

const root = join(import.meta.dirname, '..', '..')
const target = join(root, 'data', 'wilayah')
const check = process.argv.includes('--check')
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

async function get(url: string, accept?: string) {
  const response = await fetch(url, { headers: { 'User-Agent': 'wilayah-update', ...(accept ? { Accept: accept } : {}) } })
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`)
  return response
}

type Source = (typeof sources)[keyof typeof sources]

/** sources.json in its committed layout: one line per file, so an update's diff shows only the lines that changed. */
function format(all: typeof sources) {
  const files = (source: Source) => Object.entries(source.files).map(([name, file]) => `      ${JSON.stringify(name)}: ${JSON.stringify(file).replace(/^\{(.*)\}$/, '{ $1 }').replace(/":/g, '": ').replace(/,"/g, ', "')}`)
  const blocks = Object.entries(all).map(([key, source]) => [
    `  ${JSON.stringify(key)}: {`,
    `    "repository": ${JSON.stringify(source.repository)},`,
    `    "commit": ${JSON.stringify(source.commit)},`,
    '    "files": {',
    files(source).join(',\n'),
    '    }',
    '  }',
  ].join('\n'))
  return `{\n${blocks.join(',\n')}\n}\n`
}
const downloads = new Map<string, Uint8Array>()
let updated = 0
for (const [key, source] of Object.entries(sources) as [keyof typeof sources, Source][]) {
  const head = await (await get(`https://api.github.com/repos/${source.repository}/commits/HEAD`, 'application/vnd.github+json')).json() as
    { sha: string; commit: { committer: { date: string }; message: string } }
  if (head.sha === source.commit) {
    console.log(`${source.repository}: up to date (${source.commit.slice(0, 10)}).`)
    continue
  }
  const changed: string[] = []
  const hashes: Record<string, string> = {}
  for (const [name, file] of Object.entries(source.files)) {
    const bytes = new Uint8Array(await (await get(`https://raw.githubusercontent.com/${source.repository}/${head.sha}/${file.path}`)).arrayBuffer())
    hashes[name] = sha256(bytes)
    if (hashes[name] !== file.sha256) changed.push(name)
    downloads.set(name, bytes)
  }
  const what = `${head.sha.slice(0, 10)} (${head.commit.committer.date}, "${head.commit.message.split('\n')[0]}")`
  if (!changed.length) {
    console.log(`${source.repository}: new commit ${what}, but the source files are the same; keeping ${source.commit.slice(0, 10)}.`)
    continue
  }
  console.log(`${source.repository}: new commit ${what} changes ${changed.join(', ')}.`)
  if (check) continue
  sources[key].commit = head.sha
  for (const [name, file] of Object.entries(sources[key].files)) file.sha256 = hashes[name]!
  mkdirSync(target, { recursive: true })
  for (const name of Object.keys(source.files)) writeFileSync(join(target, name), downloads.get(name)!)
  updated++
}

if (updated) {
  writeFileSync(join(import.meta.dirname, 'sources.json'), format(sources))
  console.log('Pinned the new commits in scripts/wilayah/sources.json and saved the files in data/wilayah/.')
  console.log('Next: `bun run wilayah:build`, review the changes it prints, then commit (with scripts/wilayah/changelog/).')
}
