// `RELEASE_USECASE=resto RELEASE_VERSION=1.0.0 bun scripts/release.ts`: build a release for the web installer
// (docs/decisions/0002-web-installer.md) into release/. Run by .github/workflows/release.yml on a tag `<usecase>/v<semver>`.
//
//   1. a clean `vite build` with the release identity (scripts/lib/build-info.ts);
//   2. a smoke test: `vite preview`, then GET /api/version must answer this release, and gives the migration names;
//   3. a size check: the compressed Worker must fit the free plan;
//   4. release/<usecase>-<version>.zip with worker/ (the Worker bundle and its generated wrangler.json), client/
//      (static assets), .dev.vars.example and release.json; and a .sha256 next to it.
//
// The zip never holds .dev.vars: `vite build` copies the local one into dist/, so it is left out by name.
// `notes` in release.json is the plain text of this version's section in src/project/release-notes.md
// (scripts/lib/release-notes.ts), or null, with a warning when the project has an installer.json.
// A usecase is listed by the installer only when release.json has a title, from src/project/installer.json
// ({ "title": "...", "description": "..." }, Indonesian). Its `vectorize` gives the shape of each Vectorize index the Worker
// binds, which wrangler.json cannot hold and the installer needs to create the index:
// [{ "binding": "VECTORS", "dimensions": 1024, "metric": "cosine", "metadataIndexes": [{ "propertyName": "product_id", "indexType": "number" }] }].
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync, cpSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { buildInfo } from './lib/build-info'
import { parseTemplate } from './lib/dev-vars-template'
import { missingNotes, releaseNotes, RELEASE_NOTES_FILE } from './lib/release-notes'

/** Workers free plan: 3 MB after compression (paid: 10 MB). */
const FREE_PLAN_LIMIT = 3 * 1024 * 1024
const PREVIEW_PORT = 4317
const EXCLUDED = new Set(['.dev.vars', '.vite'])

const fail = (message: string): never => { console.error(`\n${message}`); process.exit(1) }

/** Vectorize's limits (developers.cloudflare.com/vectorize/platform/limits): the installer refuses more. */
const VECTORIZE_MAX_DIMENSIONS = 1536
const VECTORIZE_MAX_METADATA_INDEXES = 10

type VectorizeIndex = {
  binding: string
  dimensions: number
  metric: 'cosine' | 'euclidean' | 'dot-product'
  metadataIndexes: { propertyName: string; indexType: 'string' | 'number' | 'boolean' }[]
}

/** The installer.json shape of each Vectorize binding in wrangler.json: exactly one per binding, and none for another. */
function vectorizeIndexes(bindings: { binding: string }[], declared: VectorizeIndex[]): VectorizeIndex[] {
  const names = bindings.map(binding => binding.binding)
  const unknown = declared.filter(index => !names.includes(index.binding)).map(index => index.binding)
  if (unknown.length) fail(`src/project/installer.json describes Vectorize indexes wrangler.jsonc does not bind: ${unknown.join(', ')}.`)
  return names.map(name => {
    const found = declared.filter(index => index.binding === name)
    if (found.length !== 1) fail(`src/project/installer.json must describe the Vectorize binding ${name} once (vectorize: dimensions, metric, metadataIndexes).`)
    const index = found[0]!
    if (!Number.isInteger(index.dimensions) || index.dimensions < 1 || index.dimensions > VECTORIZE_MAX_DIMENSIONS
      || !['cosine', 'euclidean', 'dot-product'].includes(index.metric)
      || !Array.isArray(index.metadataIndexes) || index.metadataIndexes.length > VECTORIZE_MAX_METADATA_INDEXES
      || index.metadataIndexes.some(meta => !meta.propertyName || !['string', 'number', 'boolean'].includes(meta.indexType))
      || new Set(index.metadataIndexes.map(meta => meta.propertyName)).size !== index.metadataIndexes.length)
      fail(`src/project/installer.json: the Vectorize index ${name} needs dimensions (an integer from 1 to ${VECTORIZE_MAX_DIMENSIONS}), metric (cosine, euclidean, dot-product), and metadataIndexes (at most ${VECTORIZE_MAX_METADATA_INDEXES}, each property once: [{ propertyName, indexType: string|number|boolean }]).`)
    return { binding: name, dimensions: index.dimensions, metric: index.metric, metadataIndexes: index.metadataIndexes.map(({ propertyName, indexType }) => ({ propertyName, indexType })) }
  })
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const build = buildInfo()
if (!build.usecase || build.version.endsWith('-dev')) fail('Set RELEASE_USECASE and RELEASE_VERSION (MAJOR.MINOR.PATCH).')
const name = `${build.usecase}-${build.version}`

// Before the slow build: a mistake in the notes stops the release, missing notes only warn.
const hasListing = existsSync(join(root, 'src/project/installer.json'))
const notes = readNotes()
if (!notes && hasListing) console.warn(`${process.env.GITHUB_ACTIONS ? '::warning::' : '\nWarning: '}${missingNotes(build.version)}`)

function readNotes(): string | null {
  const path = join(root, RELEASE_NOTES_FILE)
  try {
    return releaseNotes(existsSync(path) ? readFileSync(path, 'utf8') : '', build.version)
  } catch (error) {
    return fail((error as Error).message)
  }
}

const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))
const start = (command: string[], cwd = root, stdout: 'inherit' | 'ignore' = 'inherit') =>
  spawn(command[0]!, command.slice(1), { cwd, stdio: ['ignore', stdout, 'inherit'] })
const exited = (child: ChildProcess) => new Promise<number>(done => child.on('close', code => done(code ?? 1)))

async function run(command: string[], cwd = root) {
  if ((await exited(start(command, cwd))) !== 0) fail(`Failed: ${command.join(' ')}`)
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(entry => {
    if (EXCLUDED.has(entry)) return []
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

// 1. Build. dist/ may hold other branches' output: start empty.
rmSync(join(root, 'dist'), { recursive: true, force: true })
const template = parseTemplate(existsSync(join(root, '.dev.vars.example')) ? readFileSync(join(root, '.dev.vars.example'), 'utf8') : '')
const devVars = join(root, '.dev.vars')
const madeDevVars = !existsSync(devVars)
// The smoke test needs every secret to start; values are throwaway (CI has no .dev.vars).
if (madeDevVars) writeFileSync(devVars, template.map(entry => `${entry.name}=${entry.generate ? entry.generate.generator.generate() : 'release-smoke-test'.padEnd(entry.min, '-')}`).join('\n') + '\n')
try {
  await run(['bunx', '--no-install', 'vite', 'build'])

  const workerDirs = readdirSync(join(root, 'dist')).filter(entry => entry !== 'client' && existsSync(join(root, 'dist', entry, 'wrangler.json')))
  if (workerDirs.length !== 1) fail(`Expected one Worker in dist/, found: ${workerDirs.join(', ') || 'none'}.`)
  const workerDir = join(root, 'dist', workerDirs[0]!)
  const clientDir = join(root, 'dist', 'client')
  const wrangler = JSON.parse(readFileSync(join(workerDir, 'wrangler.json'), 'utf8'))

  // 2. Smoke test the built Worker.
  const preview = start(['bunx', '--no-install', 'vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'], root, 'ignore')
  let version: { usecase: string | null; version: string; commit: string; migrations: string[] } | undefined
  try {
    for (let i = 0; i < 60 && !version; i++) {
      await sleep(1000)
      const response = await fetch(`http://localhost:${PREVIEW_PORT}/api/version`).catch(() => null)
      if (response?.ok) version = await response.json()
    }
  } finally {
    preview.kill()
  }
  if (!version) fail('Smoke test: GET /api/version did not answer within 60 s.')
  if (version!.usecase !== build.usecase || version!.version !== build.version || version!.commit !== build.commit) {
    fail(`Smoke test: /api/version answered ${JSON.stringify(version)}, expected ${JSON.stringify(build)}.`)
  }

  // 3. Size of what the installer uploads as the Worker (source maps are not uploaded).
  const modules = files(workerDir).filter(path => !path.endsWith('.map') && !path.endsWith('wrangler.json'))
  const gzipBytes = modules.reduce((sum, path) => sum + gzipSync(readFileSync(path)).length, 0)
  console.log(`Worker: ${(gzipBytes / 1024).toFixed(0)} KiB compressed (free plan limit ${FREE_PLAN_LIMIT / 1024 / 1024} MB).`)
  if (gzipBytes > FREE_PLAN_LIMIT) fail('The Worker is larger than the Workers free plan allows.')

  // 4. Stage and zip.
  const listing = hasListing
    ? JSON.parse(readFileSync(join(root, 'src/project/installer.json'), 'utf8')) as { title?: string; description?: string; vectorize?: VectorizeIndex[] }
    : {}
  const vectorize = vectorizeIndexes((wrangler.vectorize ?? []) as { binding: string }[], listing.vectorize ?? [])
  const release = {
    format: 1,
    usecase: build.usecase,
    version: build.version,
    commit: build.commit,
    title: listing.title ?? null,
    description: listing.description ?? null,
    notes,
    workerName: wrangler.name,
    migrations: version!.migrations,
    secrets: template.map(entry => ({
      name: entry.name,
      generate: entry.generate ? entry.generate.generator.name : null,
      prompt: entry.prompt,
      min: entry.min,
      help: entry.comments.map(line => line.replace(/^#\s?/, '')).join('\n'),
    })),
    r2Buckets: (wrangler.r2_buckets ?? []).map((bucket: { binding: string; bucket_name: string }) => ({ binding: bucket.binding, bucketName: bucket.bucket_name })),
    durableObjects: wrangler.durable_objects?.bindings ?? [],
    ...(vectorize.length ? { vectorize } : {}),
    worker: { gzipBytes, freePlan: gzipBytes <= FREE_PLAN_LIMIT },
  }
  const out = join(root, 'release')
  const stage = join(out, name)
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(stage, { recursive: true })
  for (const path of files(workerDir).filter(path => !path.endsWith('.map'))) cpSync(path, join(stage, 'worker', relative(workerDir, path)))
  if (existsSync(clientDir)) for (const path of files(clientDir)) cpSync(path, join(stage, 'client', relative(clientDir, path)))
  if (existsSync(join(root, '.dev.vars.example'))) cpSync(join(root, '.dev.vars.example'), join(stage, '.dev.vars.example'))
  writeFileSync(join(stage, 'release.json'), JSON.stringify(release, null, 2) + '\n')
  if (files(stage).some(path => path.endsWith('/.dev.vars'))) fail('Refusing to package .dev.vars.')

  const zip = join(out, `${name}.zip`)
  rmSync(zip, { force: true })
  await run(['zip', '-q', '-r', '-X', zip, '.'], stage)
  const sha256 = createHash('sha256').update(readFileSync(zip)).digest('hex')
  writeFileSync(`${zip}.sha256`, `${sha256}  ${name}.zip\n`)
  writeFileSync(join(out, `${name}.json`), JSON.stringify(release, null, 2) + '\n')
  rmSync(stage, { recursive: true, force: true })
  console.log(`\n${relative(root, zip)} (sha256 ${sha256})${release.title ? '' : '\nNo src/project/installer.json: the installer will not list this release.'}`)
} finally {
  if (madeDevVars) rmSync(devVars, { force: true })
}
