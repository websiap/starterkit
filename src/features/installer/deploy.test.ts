import { describe, expect, it } from 'vitest'
import { strToU8, zipSync, type Zippable } from 'fflate'
import type { Release } from './contract'
import { assetHash, base64, manifestOf, uploadAssets } from './deploy/assets'
import { assetsIgnore, readBundle, type WranglerJson } from './deploy/bundle'
import type { Cf, CfCall, CfResult } from './deploy/cloudflare'
import { inspectInstalled, install, VECTORIZE_PERMISSION, type InstallHooks, type StepId } from './deploy/install'
import { migrationsAfter, scriptMetadata, unsupportedBindings, VECTORIZE_INDEX, vectorizeIndexes, vectorizeIndexName } from './deploy/script'
import { inspectToken, isActive, lostPermissions, merged, parseConnections, selectAccount, withConnection, type Connection } from './deploy/connections'
import { deriveVaultKey, newSalt, openVault, sealVault, WrongPassphrase } from './deploy/vault'
import { kitData, makeSecrets, recoveryKit, SETUP_CODE } from './deploy/secrets'
import { readKit, saveKit, setupLink } from './deploy/kit'

const ACCOUNT = '0123456789abcdef0123456789abcdef'

const RELEASE: Release = {
  format: 1, usecase: 'resto', version: '1.0.0', commit: 'abc', title: 'Resto', description: 'Kasir restoran.', workerName: 'resto',
  migrations: ['0001_auth'],
  secrets: [
    { name: 'AUTH_PEPPER', generate: 'hex32', prompt: false, min: 32, help: 'Pepper.' },
    { name: 'SETTINGS_KEY', generate: 'hex32', prompt: false, min: 64, help: 'Kunci pengaturan.' },
    { name: 'GOBIZ_KEY', generate: null, prompt: true, min: 8, help: 'Kunci dari GoBiz.' },
  ],
  r2Buckets: [{ binding: 'FILES', bucketName: 'resto-files' }],
  durableObjects: [{ name: 'DB', class_name: 'RestoDb' }],
  worker: { gzipBytes: 1000, freePlan: true },
}

const WRANGLER: WranglerJson = {
  name: 'resto', main: 'index.js', compatibility_date: '2025-08-03', compatibility_flags: [],
  vars: { MODE: 'production' }, secrets: { required: ['AUTH_PEPPER', 'SETTINGS_KEY', 'GOBIZ_KEY'] },
  durable_objects: { bindings: [{ name: 'DB', class_name: 'RestoDb' }] },
  migrations: [{ tag: 'v1', new_sqlite_classes: ['RestoDb'] }, { tag: 'v2', new_sqlite_classes: ['Chat'] }],
  r2_buckets: [{ binding: 'FILES', bucket_name: 'resto-files' }],
  assets: { directory: '../client' }, triggers: {}, kv_namespaces: [], queues: { producers: [], consumers: [] }, cloudchamber: {},
}

/** A release with Workers AI and one Vectorize index (the feedback app's help center search). */
const VECTOR_RELEASE: Release = {
  ...RELEASE,
  vectorize: [{ binding: 'VECTORS', dimensions: 256, metric: 'cosine', metadataIndexes: [{ propertyName: 'product_id', indexType: 'number' }] }],
}
const VECTOR_WRANGLER: WranglerJson = { ...WRANGLER, ai: { binding: 'AI' }, vectorize: [{ binding: 'VECTORS', index_name: 'feedback-help' }] }

function releaseZip(wrangler: WranglerJson = WRANGLER, release: Release = RELEASE, extraClient: Zippable = {}) {
  return zipSync({
    'release.json': strToU8(JSON.stringify(release)),
    worker: {
      'wrangler.json': strToU8(JSON.stringify(wrangler)),
      'index.js': strToU8('export default { fetch() { return new Response("ok") } }'),
      'index.js.map': strToU8('{}'),
    },
    client: {
      '.assetsignore': strToU8('wrangler.json\n.dev.vars\n'),
      'favicon.ico': new Uint8Array([0, 1, 2]),
      assets: { 'app-1.js': strToU8('console.log(1)'), 'style-1.css': strToU8('body{}'), 'logo.svg': strToU8('<svg/>') },
      ...extraClient,
    },
    '.dev.vars.example': strToU8('AUTH_PEPPER=\n'),
  })
}

/** An in-memory Cloudflare account behind the Cf interface. */
function fakeAccount(options: { subdomain?: string | null; scripts?: Record<string, string | null>; knownHashes?: string[] } = {}) {
  const state = {
    subdomain: options.subdomain === undefined ? 'toko' : options.subdomain,
    scripts: new Map<string, { migrationTag: string | null; metadata?: Record<string, any>; modules?: string[]; workersDev?: boolean; secrets?: Map<string, string> }>(
      Object.entries(options.scripts ?? {}).map(([name, tag]) => [name, { migrationTag: tag }])),
    buckets: new Set<string>(),
    namespaces: new Map<string, { title: string; values: Map<string, string> }>(),
    kvDenied: false,
    indexes: new Map<string, { dimensions: number; metric: string; metadata: { propertyName: string; indexType: string }[] }>(),
    vectorizeDenied: false,
    /** What a missing index answers (Cloudflare's status for it is not documented). */
    missingIndexStatus: 404,
    /** Metadata indexes made but not listed yet, by `<index>/<property>` (creating one is asynchronous). */
    unlistedMetadata: new Set<string>(),
    hashes: new Set(options.knownHashes ?? []),
    pending: new Set<string>(),
    calls: [] as string[],
    failOnce: null as string | null,
  }
  const reply = (result: unknown, status = 200): CfResult => ({ status, success: status < 400, result, errors: status < 400 ? [] : [{ code: status, message: 'gagal' }] })
  const cf: Cf = async (call: CfCall) => {
    const key = `${call.method} ${call.path.replace(ACCOUNT, ':account')}`
    state.calls.push(key)
    if (state.failOnce && key.startsWith(state.failOnce)) { state.failOnce = null; return reply(null, 500) }
    const base = `/accounts/${ACCOUNT}`
    const path = call.path
    if (call.method === 'GET' && path.startsWith('/accounts?')) return reply([{ id: ACCOUNT, name: 'Toko' }])
    if (call.method === 'GET' && path === `${base}/workers/scripts`) return reply([...state.scripts].map(([id, script]) => ({ id, migration_tag: script.migrationTag })))
    if (path.startsWith(`${base}/storage/kv/`) && state.kvDenied) return reply(null, 403)
    if (call.method === 'GET' && path.startsWith(`${base}/storage/kv/namespaces?`)) {
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page') ?? '1')
      const all = [...state.namespaces].map(([id, namespace]) => ({ id, title: namespace.title }))
      return reply(all.slice((page - 1) * 100, page * 100))
    }
    if (call.method === 'POST' && path === `${base}/storage/kv/namespaces`) {
      const id = (state.namespaces.size + 1).toString(16).padStart(32, '0')
      state.namespaces.set(id, { title: (call.json as { title: string }).title, values: new Map() })
      return reply({ id, title: (call.json as { title: string }).title })
    }
    let match = /\/storage\/kv\/namespaces\/([0-9a-f]{32})\/values\/([^/]+)$/.exec(path)
    if (match) {
      const namespace = state.namespaces.get(match[1]!)
      if (!namespace) return reply(null, 404)
      if (call.method === 'PUT') { namespace.values.set(match[2]!, JSON.stringify(call.json)); return reply(null) }
      // A KV read answers the stored value itself, not an envelope.
      const value = namespace.values.get(match[2]!)
      return value === undefined ? reply(null, 404) : { status: 200, success: !!call.raw, result: call.raw ? JSON.parse(value) : null, errors: [] }
    }
    if (path.startsWith(`${base}/vectorize/`)) {
      if (state.vectorizeDenied) return reply(null, 403)
      const indexes = `${base}/vectorize/v2/indexes`
      if (call.method === 'GET' && path === indexes) return reply([...state.indexes].map(([name, index]) => ({ name, config: { dimensions: index.dimensions, metric: index.metric } })))
      if (call.method === 'POST' && path === indexes) {
        const body = call.json as { name: string; config: { dimensions: number; metric: string } }
        if (state.indexes.has(body.name)) return reply(null, 409)
        state.indexes.set(body.name, { ...body.config, metadata: [] })
        return reply({ name: body.name, config: body.config })
      }
      const found = new RegExp(`^${indexes}/([^/]+)(/metadata_index/(list|create))?$`).exec(path)
      const index = found ? state.indexes.get(found[1]!) : undefined
      if (found && !found[2] && call.method === 'GET') return index ? reply({ name: found[1], config: { dimensions: index.dimensions, metric: index.metric } }) : reply(null, state.missingIndexStatus)
      if (found && index && found[3] === 'list' && call.method === 'GET') {
        const listed = index.metadata.filter(entry => !state.unlistedMetadata.has(`${found[1]}/${entry.propertyName}`))
        for (const entry of index.metadata) state.unlistedMetadata.delete(`${found[1]}/${entry.propertyName}`) // listed from the next read on
        // As Cloudflare answers: the type capitalized ("Number"), unlike what it takes.
        return reply({ metadataIndexes: listed.map(entry => ({ ...entry, indexType: entry.indexType[0]!.toUpperCase() + entry.indexType.slice(1) })) })
      }
      if (found && index && found[3] === 'create' && call.method === 'POST') {
        const meta = call.json as { propertyName: string; indexType: string }
        if (index.metadata.some(entry => entry.propertyName === meta.propertyName)) return reply(null, 409)
        index.metadata.push(meta)
        return reply({ mutationId: 'm' })
      }
    }
    match = /\/r2\/buckets\/([^/]+)$/.exec(path)
    if (call.method === 'GET' && match) return state.buckets.has(match[1]!) ? reply({ name: match[1] }) : reply(null, 404)
    if (call.method === 'POST' && path === `${base}/r2/buckets`) { state.buckets.add((call.json as { name: string }).name); return reply({}) }
    if (call.method === 'POST' && path.endsWith('/assets-upload-session')) {
      const manifest = (call.json as { manifest: Record<string, { hash: string }> }).manifest
      const missing = Object.values(manifest).map(entry => entry.hash).filter(hash => !state.hashes.has(hash))
      state.pending = new Set(missing)
      const buckets = []
      for (let i = 0; i < missing.length; i += 2) buckets.push(missing.slice(i, i + 2))
      return reply({ jwt: missing.length ? 'upload-jwt' : 'completion-jwt', buckets })
    }
    if (call.method === 'POST' && path.endsWith('/workers/assets/upload?base64=true')) {
      if (call.token !== 'upload-jwt') return reply(null, 401)
      for (const [hash, file] of call.form!.entries()) {
        expect(await (file as File).text()).toMatch(/^[A-Za-z0-9+/=]*$/)
        state.hashes.add(hash)
        state.pending.delete(hash)
      }
      return state.pending.size ? reply(null) : reply({ jwt: 'completion-jwt' }, 201)
    }
    match = /\/workers\/scripts\/([^/]+)\/settings$/.exec(path)
    if (call.method === 'GET' && match) {
      const script = state.scripts.get(match[1]!)
      if (!script) return reply(null, 404)
      return reply({ bindings: [...(script.secrets?.keys() ?? [])].map(name => ({ name, type: 'secret_text' })) })
    }
    match = /\/workers\/scripts\/([^/]+)$/.exec(path)
    if (call.method === 'PUT' && match) {
      // Like Cloudflare: no Worker is accepted before the account has a workers.dev subdomain.
      if (!state.subdomain) return { status: 400, success: false, errors: [{ code: 10063, message: 'You need a workers.dev subdomain in order to proceed.' }], result: null }
      const metadata = JSON.parse(await (call.form!.get('metadata') as File).text())
      const current = state.scripts.get(match[1]!)?.migrationTag ?? null
      if (metadata.migrations && (metadata.migrations.old_tag ?? null) !== current) return reply(null, 412)
      if (metadata.assets && metadata.assets.jwt !== 'completion-jwt') return reply(null, 400)
      const modules = [...call.form!.keys()].filter(name => name !== 'metadata')
      // Like Cloudflare: secrets the metadata does not repeat are dropped, unless `keep_bindings` names their type.
      const secrets = new Map<string, string>(metadata.keep_bindings?.includes('secret_text') ? state.scripts.get(match[1]!)?.secrets : [])
      for (const binding of metadata.bindings) if (binding.type === 'secret_text') secrets.set(binding.name, binding.text)
      state.scripts.set(match[1]!, { migrationTag: metadata.migrations?.new_tag ?? current, metadata, modules, secrets })
      return reply({ id: match[1] })
    }
    if (path === `${base}/workers/subdomain`) {
      if (call.method === 'GET') return state.subdomain ? reply({ subdomain: state.subdomain }) : reply(null, 404)
      state.subdomain = (call.json as { subdomain: string }).subdomain
      return reply({ subdomain: state.subdomain })
    }
    match = /\/workers\/scripts\/([^/]+)\/subdomain$/.exec(path)
    if (call.method === 'POST' && match) { state.scripts.get(match[1]!)!.workersDev = true; return reply({ enabled: true }) }
    throw new Error(`unexpected call ${key}`)
  }
  return { cf, state }
}

function hooks(live = true): InstallHooks & { log: string[] } {
  const log: string[] = []
  return {
    log,
    step: (id: StepId, state) => log.push(`${id}:${state}`),
    probe: async () => ({ status: 200, version: live ? { usecase: 'resto', version: '1.0.0', commit: 'abc', migrations: [] } : null }),
    sleep: async () => {},
    liveAttempts: 3,
  }
}

const secrets = () => makeSecrets(RELEASE, WRANGLER.secrets!.required!, { GOBIZ_KEY: 'gobiz-secret-1' })

describe('release bundle', () => {
  it('unpacks the Worker without wrangler.json and maps, and the assets without what .assetsignore lists', () => {
    const bundle = readBundle(releaseZip())
    expect(bundle.release.usecase).toBe('resto')
    expect([...bundle.worker.keys()]).toEqual(['index.js'])
    expect([...bundle.client.keys()].sort()).toEqual(['assets/app-1.js', 'assets/logo.svg', 'assets/style-1.css', 'favicon.ico'])
  })

  it('keeps _headers and _redirects at the root of the assets apart, as rules, like Wrangler', () => {
    const headers = '/api/*\n  Access-Control-Allow-Origin: *\n'
    const bundle = readBundle(releaseZip(WRANGLER, RELEASE, {
      '_headers': strToU8(headers), '_redirects': strToU8('/old /new 301\n'), docs: { '_headers': strToU8('not a rule file') },
    }))
    expect(bundle.assetRules).toEqual({ _headers: headers, _redirects: '/old /new 301\n' })
    expect([...bundle.client.keys()]).not.toContain('_headers')
    expect([...bundle.client.keys()]).not.toContain('_redirects')
    expect([...bundle.client.keys()]).toContain('docs/_headers') // only the root files are rules
    expect(readBundle(releaseZip()).assetRules).toEqual({})
  })

  it('refuses something that is not a release zip', () => {
    expect(() => readBundle(new Uint8Array([1, 2, 3]))).toThrow(/rusak/)
    expect(() => readBundle(zipSync({ 'release.json': strToU8('{}') }))).toThrow(/tidak lengkap/)
  })

  it('reads .assetsignore patterns like Wrangler', () => {
    const ignored = assetsIgnore('wrangler.json\n# comment\n*.map\n/private/\n')
    expect(['wrangler.json', 'a/wrangler.json', 'x.js.map', 'deep/x.map', 'private/a.txt', '.assetsignore'].every(ignored)).toBe(true)
    expect(['app.js', 'a/private/b.txt', 'wrangler.jsonc'].some(ignored)).toBe(false)
  })
})

describe('assets', () => {
  it('hashes base64 content plus extension into 32 hex characters, per path', async () => {
    const bytes = strToU8('body{}')
    const hash = await assetHash(bytes, 'a.css')
    expect(hash).toMatch(/^[0-9a-f]{32}$/)
    expect(await assetHash(bytes, 'b.css')).toBe(hash)
    expect(await assetHash(bytes, 'b.txt')).not.toBe(hash)
    expect(base64(strToU8('hi'))).toBe('aGk=')
    expect(await manifestOf(new Map([['a.css', bytes]]))).toEqual({ '/a.css': { hash, size: 6 } })
  })

  it('uploads only the missing files, then nothing on a second run', async () => {
    const { client } = readBundle(releaseZip())
    const { cf, state } = fakeAccount()
    expect(await uploadAssets(cf, ACCOUNT, 'resto', client)).toBe('completion-jwt')
    expect(state.calls.filter(call => call.includes('assets/upload'))).toHaveLength(2) // 4 files, 2 per bucket
    state.calls = []
    expect(await uploadAssets(cf, ACCOUNT, 'resto', client)).toBe('completion-jwt')
    expect(state.calls).toEqual(['POST /accounts/:account/workers/scripts/resto/assets-upload-session'])
  })
})

describe('script metadata', () => {
  it('maps the generated wrangler.json to bindings, migrations, assets, and tags', () => {
    const bundle = readBundle(releaseZip())
    const metadata = scriptMetadata(bundle, { workerName: 'warung', secrets: { AUTH_PEPPER: 'p' }, assetsJwt: 'jwt' })
    expect(metadata).toEqual({
      main_module: 'index.js',
      compatibility_date: '2025-08-03',
      bindings: [
        { type: 'durable_object_namespace', name: 'DB', class_name: 'RestoDb' },
        { type: 'r2_bucket', name: 'FILES', bucket_name: 'warung-files' },
        { type: 'plain_text', name: 'MODE', text: 'production' },
        { type: 'secret_text', name: 'AUTH_PEPPER', text: 'p' },
      ],
      migrations: { new_tag: 'v2', steps: [{ new_sqlite_classes: ['RestoDb'] }, { new_sqlite_classes: ['Chat'] }] },
      assets: { jwt: 'jwt' },
      tags: ['installer', 'usecase:resto', 'version:1.0.0'],
    })
  })

  it('sends only the migrations after the current tag, none at the last, and refuses an unknown tag', () => {
    expect(migrationsAfter(WRANGLER.migrations, 'v1')).toEqual({ old_tag: 'v1', new_tag: 'v2', steps: [{ new_sqlite_classes: ['Chat'] }] })
    expect(migrationsAfter(WRANGLER.migrations, 'v2')).toBeUndefined()
    expect(() => migrationsAfter(WRANGLER.migrations, 'v9')).toThrow(/tidak dikenal/)
  })

  it('names the bindings the installer cannot create', () => {
    expect(unsupportedBindings(WRANGLER)).toEqual([])
    expect(unsupportedBindings(VECTOR_WRANGLER)).toEqual([])
    expect(unsupportedBindings({ ...WRANGLER, kv_namespaces: [{ binding: 'KV', id: 'x' }], images: { binding: 'I' }, queues: { producers: [{}] } }))
      .toEqual(['kv_namespaces', 'images', 'queues'])
    expect(unsupportedBindings({ ...WRANGLER, ai: { remote: true } })).toEqual(['ai']) // an ai entry without a binding name
    expect(unsupportedBindings({ ...WRANGLER, browser: { remote: true } })).toEqual(['browser'])
  })

  it('binds Cloudflare\'s browser, which needs nothing created', () => {
    // As a build writes an unused and a used one.
    expect(unsupportedBindings({ ...WRANGLER, browser: {} })).toEqual([])
    const wrangler = { ...WRANGLER, browser: { binding: 'BROWSER' } }
    expect(unsupportedBindings(wrangler)).toEqual([])
    expect(scriptMetadata(readBundle(releaseZip(wrangler)), { workerName: 'warung', secrets: {} }).bindings).toContainEqual({ type: 'browser', name: 'BROWSER' })
  })

  it('sends the _headers and _redirects rules with the assets, next to the routing options', () => {
    const wrangler = { ...WRANGLER, assets: { directory: '../client', binding: 'ASSETS', not_found_handling: 'none' } }
    const bundle = readBundle(releaseZip(wrangler, RELEASE, { '_headers': strToU8('/a\n  X-A: 1\n'), '_redirects': strToU8('/b /c\n') }))
    expect(scriptMetadata(bundle, { workerName: 'warung', secrets: {}, assetsJwt: 'jwt' }).assets).toEqual({
      jwt: 'jwt', config: { not_found_handling: 'none', _headers: '/a\n  X-A: 1\n', _redirects: '/b /c\n' },
    })
  })

  it('binds a Rate Limiting namespace as wrangler.json declares it, and refuses one it cannot read', () => {
    const limit = { name: 'API_LIMIT', namespace_id: '2101', simple: { limit: 120, period: 60 } }
    const wrangler = { ...WRANGLER, ratelimits: [limit] }
    expect(unsupportedBindings(wrangler)).toEqual([])
    expect(scriptMetadata(readBundle(releaseZip(wrangler)), { workerName: 'warung', secrets: {} }).bindings)
      .toContainEqual({ type: 'ratelimit', name: 'API_LIMIT', namespace_id: '2101', simple: { limit: 120, period: 60 } })
    for (const wrong of [{ ...limit, namespace_id: 'abc' }, { ...limit, simple: { limit: 0, period: 60 } }, { ...limit, simple: { limit: 5, period: 30 } }, { simple: limit.simple }]) {
      expect(() => scriptMetadata(readBundle(releaseZip({ ...WRANGLER, ratelimits: [wrong] })), { workerName: 'warung', secrets: {} }), JSON.stringify(wrong))
        .toThrow(/Rate Limiting/)
    }
  })

  it('binds Workers AI and each Vectorize index under a name per installation', () => {
    const metadata = scriptMetadata(readBundle(releaseZip(VECTOR_WRANGLER, VECTOR_RELEASE)), { workerName: 'warung', secrets: {} })
    expect(metadata.bindings).toEqual(expect.arrayContaining([
      { type: 'vectorize', name: 'VECTORS', index_name: 'warung-vectors' },
      { type: 'ai', name: 'AI' },
    ]))
    expect(JSON.stringify(metadata)).not.toContain('feedback-help') // never the name in wrangler.json
  })

  it('names a Vectorize index validly and the same way every time, for any Worker name', () => {
    expect(vectorizeIndexName('feedback', 'VECTORS')).toBe('feedback-vectors')
    expect(vectorizeIndexName('toko', 'HELP_INDEX')).toBe('toko-help-index')
    expect(vectorizeIndexName('1app', 'VECTORS')).toBe('v-1app-vectors')
    expect(vectorizeIndexName('toko', '__')).toBe('toko-index')
    const long = 'a'.repeat(62) + 'b'
    const other = 'a'.repeat(62) + 'c'
    for (const [worker, binding] of [[long, 'VECTORS'], [other, 'VECTORS'], ['9' + 'x'.repeat(62), 'SEARCH_INDEX'], ['a-'.repeat(31) + 'a', 'V'], ['ab', 'X'.repeat(40)]] as const) {
      const name = vectorizeIndexName(worker, binding)
      expect(name, `${worker} ${binding}`).toMatch(VECTORIZE_INDEX)
      expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(64)
      expect(vectorizeIndexName(worker, binding)).toBe(name)
    }
    expect(vectorizeIndexName(long, 'VECTORS')).not.toBe(vectorizeIndexName(other, 'VECTORS')) // cut names still differ
    expect(vectorizeIndexName('toko', 'VECTORS')).not.toBe(vectorizeIndexName('toko', 'OTHER'))
  })

  it('refuses a Vectorize binding whose shape release.json does not give, or gives wrongly', () => {
    expect(() => vectorizeIndexes(readBundle(releaseZip(VECTOR_WRANGLER, RELEASE)), 'feedback')).toThrow(/VECTORS tanpa ukuran dan metriknya di release\.json/)
    expect(() => scriptMetadata(readBundle(releaseZip(VECTOR_WRANGLER, RELEASE)), { workerName: 'feedback', secrets: {} })).toThrow(/release\.json/)
    const wrong = { ...VECTOR_RELEASE, vectorize: [{ ...VECTOR_RELEASE.vectorize![0]!, metric: 'manhattan' as 'cosine' }] }
    expect(() => vectorizeIndexes(readBundle(releaseZip(VECTOR_WRANGLER, wrong)), 'feedback')).toThrow(/tidak valid/)
    expect(vectorizeIndexes(readBundle(releaseZip()), 'resto')).toEqual([])
  })
})

describe('secrets', () => {
  it('generates what the release generates, takes typed ones, and adds SETUP_CODE', () => {
    const values = secrets()
    expect(values.AUTH_PEPPER).toMatch(/^[0-9a-f]{64}$/)
    expect(values.SETTINGS_KEY).toMatch(/^[0-9a-f]{64}$/)
    expect(values.SETTINGS_KEY).not.toBe(values.AUTH_PEPPER)
    expect(values.GOBIZ_KEY).toBe('gobiz-secret-1')
    expect(values[SETUP_CODE]).toMatch(/^[0-9a-f]{32}$/)
  })

  it('refuses a missing or short typed secret and an undescribed required one', () => {
    expect(() => makeSecrets(RELEASE, [], {})).toThrow(/GOBIZ_KEY: Wajib diisi/)
    expect(() => makeSecrets(RELEASE, [], { GOBIZ_KEY: 'short' })).toThrow(/Minimal 8/)
    expect(() => makeSecrets(RELEASE, ['DATA_KEY'], { GOBIZ_KEY: 'gobiz-secret-1' })).toThrow(/DATA_KEY/)
  })

  it('writes every value into the recovery kit, in .dev.vars format', () => {
    const values = secrets()
    const kit = recoveryKit(kitData({ release: RELEASE, workerName: 'resto', accountId: ACCOUNT, now: new Date(0) }, values))
    for (const [name, value] of Object.entries(values)) expect(kit).toContain(`\n${name}=${value}\n`)
    expect(kit).toContain('# Kunci dari GoBiz.')
  })
})

describe('recovery kit in the account\'s KV', () => {
  const info = { release: RELEASE, workerName: 'resto', accountId: ACCOUNT, now: new Date(0) }

  it('keeps the kit in its own namespace and reads it back', async () => {
    const { cf, state } = fakeAccount()
    const values = secrets()
    expect(await readKit(cf, ACCOUNT, 'resto')).toBeNull()
    await saveKit(cf, ACCOUNT, kitData(info, values), false)
    expect([...state.namespaces.values()].map(namespace => namespace.title)).toEqual(['resto-kit'])
    const kept = await readKit(cf, ACCOUNT, 'resto')
    expect(Object.fromEntries(kept!.secrets.map(secret => [secret.name, secret.value]))).toEqual(values)
    await saveKit(cf, ACCOUNT, kitData(info, values), false) // a retry: same namespace, same kit
    expect(state.namespaces.size).toBe(1)
    const other = secrets()
    await saveKit(cf, ACCOUNT, kitData(info, other), false) // a new install after one that never finished: replaced
    expect((await readKit(cf, ACCOUNT, 'resto'))!.secrets.find(secret => secret.name === 'AUTH_PEPPER')!.value).toBe(other.AUTH_PEPPER)
    expect(await readKit(cf, ACCOUNT, 'kasir')).toBeNull()
  })

  it('prefills setup only from the matching kit at the current workers.dev address', async () => {
    const { cf, state } = fakeAccount()
    const code = 'test+code #&'
    const kit = kitData(info, { [SETUP_CODE]: code, AUTH_PEPPER: 'not-in-the-link' })
    await saveKit(cf, ACCOUNT, kit, false)
    const kept = await readKit(cf, ACCOUNT, 'resto')
    state.subdomain = 'new-toko'
    const url = new URL((await setupLink(cf, ACCOUNT, 'resto', kept))!)
    expect(url.origin + url.pathname).toBe('https://resto.new-toko.workers.dev/setup')
    expect(url.search).toBe('')
    expect([...new URLSearchParams(url.hash.slice(1))]).toEqual([['setup', code]])
    expect(await setupLink(cf, ACCOUNT, 'other', kept)).toBeNull()
    expect(await setupLink(cf, ACCOUNT, 'resto', { ...kit, accountId: 'f'.repeat(32) })).toBeNull()
    expect(await setupLink(cf, ACCOUNT, 'resto', kitData(info, {}))).toBeNull()
    state.subdomain = 'outside.example/path'
    await expect(setupLink(cf, ACCOUNT, 'resto', kept)).rejects.toThrow(/workers\.dev/)
  })

  it('adds an upgrade\'s new secrets to the kit and keeps the old values', async () => {
    const { cf } = fakeAccount()
    const values = secrets()
    await saveKit(cf, ACCOUNT, kitData(info, values), false)
    const upgrade = { ...RELEASE, version: '1.1.0', secrets: [...RELEASE.secrets, { name: 'DATA_KEY', generate: 'hex32', prompt: false, min: 32, help: 'Data.' }] }
    await saveKit(cf, ACCOUNT, kitData({ ...info, release: upgrade }, { DATA_KEY: 'd'.repeat(64), AUTH_PEPPER: 'changed' }), true)
    const kept = await readKit(cf, ACCOUNT, 'resto')
    expect(kept!.version).toBe('1.1.0')
    expect(kept!.secrets.find(secret => secret.name === 'AUTH_PEPPER')!.value).toBe(values.AUTH_PEPPER)
    expect(kept!.secrets.map(secret => secret.name)).toContain('DATA_KEY')
  })

  it('throws when the token may not use KV, so the page asks for a download instead', async () => {
    const { cf, state } = fakeAccount()
    state.kvDenied = true
    await expect(saveKit(cf, ACCOUNT, kitData(info, secrets()), false)).rejects.toThrow(/namespace KV gagal/)
  })
})

describe('install', () => {
  it('creates the bucket, uploads assets and the script, enables workers.dev, and waits for the version', async () => {
    const { cf, state } = fakeAccount()
    const run = hooks()
    const values = secrets()
    const result = await install(cf, { accountId: ACCOUNT, workerName: 'resto', bundle: readBundle(releaseZip()), secrets: values, ownScripts: new Set() }, run)
    expect(result).toEqual({ host: 'resto.toko.workers.dev', url: 'https://resto.toko.workers.dev', live: true })
    expect(state.buckets).toEqual(new Set(['resto-files']))
    const script = state.scripts.get('resto')!
    expect(script.workersDev).toBe(true)
    expect(script.migrationTag).toBe('v2')
    expect(script.modules).toEqual(['index.js'])
    expect(script.metadata!.bindings.filter((binding: { type: string }) => binding.type === 'secret_text').map((binding: { name: string; text: string }) => [binding.name, binding.text]))
      .toEqual(Object.entries(values))
    expect(run.log.filter(entry => entry.endsWith(':done'))).toEqual(['verify:done', 'buckets:done', 'assets:done', 'script:done', 'subdomain:done', 'live:done'])
    expect(state.calls.some(call => call.startsWith('DELETE'))).toBe(false)
  })

  it('refuses a Worker that is not an older version of this app, before it uploads anything', async () => {
    const next = (changes: Partial<Release>): Release => ({ ...RELEASE, version: '1.1.0', ...changes })
    const cases: [string, Release, { usecase: string | null; version: string; migrations: string[] } | null, RegExp][] = [
      ['the same version', RELEASE, { usecase: 'resto', version: '1.0.0', migrations: ['0001_auth'] }, /sudah memakai versi 1\.0\.0/],
      ['a newer running version', RELEASE, { usecase: 'resto', version: '1.2.0', migrations: ['0001_auth'] }, /lebih baru/],
      ['another usecase', next({}), { usecase: 'absensi', version: '1.0.0', migrations: ['0001_auth'] }, /bukan aplikasi Resto/],
      ['a build without a migration of the running app', next({ migrations: ['0001_auth'] }), { usecase: 'resto', version: '1.0.0', migrations: ['0001_auth', '0002_tags'] }, /tidak memuat migrasi.*0002_tags/],
      ['an app that does not answer', next({}), null, /tidak bisa dibaca/],
    ]
    for (const [, release, running, message] of cases) {
      const { cf, state } = fakeAccount({ scripts: { resto: 'v2' } })
      state.scripts.get('resto')!.secrets = new Map([['AUTH_PEPPER', 'old']])
      const run = { ...hooks(), probe: async () => ({ status: running ? 200 : 503, version: running ? { ...running, commit: 'old' } : null }) }
      await expect(install(cf, { accountId: ACCOUNT, workerName: 'resto', bundle: readBundle(releaseZip(WRANGLER, release)), secrets: secrets(), ownScripts: new Set(), backedUp: true }, run))
        .rejects.toThrow(message)
      expect(state.calls.some(call => call.startsWith('PUT') || call.includes('assets') || call.includes('r2/buckets') && call.startsWith('POST'))).toBe(false)
      expect(state.scripts.get('resto')!.secrets).toEqual(new Map([['AUTH_PEPPER', 'old']]))
    }
  })

  it('says there is nothing to upgrade when no Worker has the name', async () => {
    const { cf } = fakeAccount()
    expect(await inspectInstalled(cf, ACCOUNT, 'resto', RELEASE, hooks().probe)).toBeNull()
  })

  describe('upgrade', () => {
    const NEXT: Release = { ...RELEASE, version: '1.1.0', migrations: ['0001_auth', '0002_tags'] }
    const OLD_SECRETS = [['AUTH_PEPPER', 'old-pepper'], ['SETTINGS_KEY', 'old-settings-key'], ['GOBIZ_KEY', 'old-gobiz'], [SETUP_CODE, 'old-code']] as const
    /** An installed 1.0.0 that answers as the new version once its script has been uploaded again. */
    function installed() {
      const account = fakeAccount({ scripts: { resto: 'v1' } })
      account.state.scripts.get('resto')!.secrets = new Map(OLD_SECRETS)
      const run: InstallHooks & { log: string[] } = {
        ...hooks(),
        probe: async () => ({
          status: 200,
          version: account.state.scripts.get('resto')!.metadata
            ? { usecase: 'resto', version: NEXT.version, commit: 'new', migrations: NEXT.migrations }
            : { usecase: 'resto', version: '1.0.0', commit: 'old', migrations: ['0001_auth'] },
        }),
      }
      return { ...account, run }
    }
    const plan = (values: Record<string, string>, more: object = {}) =>
      ({ accountId: ACCOUNT, workerName: 'resto', bundle: readBundle(releaseZip(WRANGLER, NEXT)), secrets: values, ownScripts: new Set<string>(), ...more })

    it('reads the running version, the migrations it lacks, and the secrets it has', async () => {
      const { cf, run } = installed()
      expect(await inspectInstalled(cf, ACCOUNT, 'resto', NEXT, run.probe)).toEqual({
        version: '1.0.0', migrations: ['0001_auth'], newMigrations: ['0002_tags'],
        secretNames: OLD_SECRETS.map(([name]) => name), host: 'resto.toko.workers.dev',
      })
    })

    it('replaces the code and keeps every secret as it was, moving only the Durable Object migrations after its tag', async () => {
      const { cf, state, run } = installed()
      const values = makeSecrets(NEXT, WRANGLER.secrets!.required!, {}, OLD_SECRETS.map(([name]) => name))
      expect(values).toEqual({}) // nothing new to make, and no new SETUP_CODE
      const result = await install(cf, plan(values, { backedUp: true }), run)
      expect(result).toEqual({ host: 'resto.toko.workers.dev', url: 'https://resto.toko.workers.dev', live: true })
      const script = state.scripts.get('resto')!
      expect(script.secrets).toEqual(new Map(OLD_SECRETS))
      expect(script.metadata!.keep_bindings).toEqual(['secret_text'])
      expect(script.metadata!.bindings.some((binding: { type: string }) => binding.type === 'secret_text')).toBe(false)
      expect(script.metadata!.migrations).toMatchObject({ old_tag: 'v1', new_tag: 'v2' })
      expect(script.metadata!.tags).toContain('version:1.1.0')
      expect(state.calls.some(call => call.endsWith('/subdomain') && call.startsWith('POST'))).toBe(false) // the address stays as it is
      expect(run.log.filter(entry => entry.endsWith(':done'))).toEqual(['verify:done', 'buckets:done', 'assets:done', 'script:done', 'subdomain:done', 'live:done'])
    })

    it('never overwrites a secret the Worker has, even when the plan carries a new value for it, and adds the ones it lacks', async () => {
      const { cf, state, run } = installed()
      state.scripts.get('resto')!.secrets!.delete('GOBIZ_KEY') // an older install without it
      const release: Release = { ...NEXT, secrets: [...NEXT.secrets, { name: 'WEBHOOK_KEY', generate: 'hex32', prompt: false, min: 64, help: '' }] }
      const wrangler = { ...WRANGLER, secrets: { required: [...WRANGLER.secrets!.required!, 'WEBHOOK_KEY'] } }
      const names = ['AUTH_PEPPER', 'SETTINGS_KEY', SETUP_CODE]
      const values = makeSecrets(release, wrangler.secrets.required, { GOBIZ_KEY: 'typed-gobiz-key' }, names)
      expect(Object.keys(values).sort()).toEqual(['GOBIZ_KEY', 'WEBHOOK_KEY'])
      // A plan that wrongly carries fresh values for the secrets the Worker has:
      const carried = { ...values, AUTH_PEPPER: 'NEW-pepper', SETTINGS_KEY: 'NEW-key', [SETUP_CODE]: 'NEW-code' }
      await install(cf, { ...plan(carried, { backedUp: true }), bundle: readBundle(releaseZip(wrangler, release)) }, run)
      const after = state.scripts.get('resto')!.secrets!
      expect(after.get('AUTH_PEPPER')).toBe('old-pepper')
      expect(after.get('SETTINGS_KEY')).toBe('old-settings-key')
      expect(after.get(SETUP_CODE)).toBe('old-code')
      expect(after.get('GOBIZ_KEY')).toBe('typed-gobiz-key')
      expect(after.get('WEBHOOK_KEY')).toBe(values.WEBHOOK_KEY)
    })

    it('refuses to upgrade when a secret the new version needs was not supplied', async () => {
      const { cf, state, run } = installed()
      state.scripts.get('resto')!.secrets!.delete('GOBIZ_KEY')
      await expect(install(cf, plan({}, { backedUp: true }), run)).rejects.toThrow(/rahasia baru.*GOBIZ_KEY/)
      expect(state.calls.some(call => call.startsWith('PUT'))).toBe(false)
    })

    it('needs the backup checkbox when the version adds migrations, and not when it adds none', async () => {
      const first = installed()
      await expect(install(first.cf, plan({}), first.run)).rejects.toThrow(/Admin > Backup/)
      expect(first.state.calls.some(call => call.startsWith('PUT'))).toBe(false)
      const second = installed()
      const same: Release = { ...NEXT, migrations: ['0001_auth'] }
      await install(second.cf, { ...plan({}), bundle: readBundle(releaseZip(WRANGLER, same)) }, second.run)
      expect(second.state.scripts.get('resto')!.metadata!.tags).toContain('version:1.1.0')
    })

    it('goes on after a failure on the same plan without looking at the app again', async () => {
      const { cf, state, run } = installed()
      const upgrade = await inspectInstalled(cf, ACCOUNT, 'resto', NEXT, run.probe)
      const retry = plan({}, { backedUp: true, upgrade })
      await install(cf, retry, run)
      expect(retry.ownScripts.has('resto')).toBe(true)
      // The app already answers as 1.1.0 now, which a first look would refuse as "the same version".
      state.calls = []
      await install(cf, retry, run)
      expect(state.scripts.get('resto')!.secrets).toEqual(new Map(OLD_SECRETS))
    })
  })

  describe('Workers AI and Vectorize', () => {
    const vectorPlan = (release: Release = VECTOR_RELEASE, more: object = {}) =>
      ({ accountId: ACCOUNT, workerName: 'feedback', bundle: readBundle(releaseZip(VECTOR_WRANGLER, release)), secrets: secrets(), ownScripts: new Set<string>(), ...more })
    const writes = (calls: string[]) => calls.filter(call => !call.startsWith('GET'))

    it('creates the index with its shape and metadata indexes, binds it and Workers AI, and creates nothing on a retry', async () => {
      const { cf, state } = fakeAccount()
      const run = hooks()
      const plan = vectorPlan()
      await install(cf, plan, run)
      expect(state.indexes).toEqual(new Map([['feedback-vectors', { dimensions: 256, metric: 'cosine', metadata: [{ propertyName: 'product_id', indexType: 'number' }] }]]))
      expect(state.scripts.get('feedback')!.metadata!.bindings).toEqual(expect.arrayContaining([
        { type: 'vectorize', name: 'VECTORS', index_name: 'feedback-vectors' }, { type: 'ai', name: 'AI' },
      ]))
      // The index exists before the script that binds it is uploaded.
      expect(state.calls.indexOf('POST /accounts/:account/vectorize/v2/indexes')).toBeLessThan(state.calls.indexOf('PUT /accounts/:account/workers/scripts/feedback'))
      state.calls = []
      await install(cf, plan, hooks())
      expect(writes(state.calls).filter(call => call.includes('vectorize'))).toEqual([])
      expect(state.calls.some(call => call.startsWith('DELETE'))).toBe(false)
    })

    it('creates a missing index whatever status Cloudflare answers for it', async () => {
      const { cf, state } = fakeAccount()
      state.missingIndexStatus = 410
      await install(cf, vectorPlan(), hooks())
      expect(state.indexes.has('feedback-vectors')).toBe(true)
    })

    it('adds a metadata index a new version brings, keeping the index and its other metadata indexes', async () => {
      const { cf, state } = fakeAccount()
      state.indexes.set('feedback-vectors', { dimensions: 256, metric: 'cosine', metadata: [{ propertyName: 'product_id', indexType: 'number' }] })
      const next: Release = { ...VECTOR_RELEASE, vectorize: [{ ...VECTOR_RELEASE.vectorize![0]!, metadataIndexes: [{ propertyName: 'product_id', indexType: 'number' }, { propertyName: 'locale', indexType: 'string' }] }] }
      await install(cf, vectorPlan(next), hooks())
      expect(state.indexes.get('feedback-vectors')!.metadata.map(entry => entry.propertyName)).toEqual(['product_id', 'locale'])
      expect(writes(state.calls).filter(call => call.includes('vectorize'))).toEqual(['POST /accounts/:account/vectorize/v2/indexes/feedback-vectors/metadata_index/create'])
    })

    it('takes a metadata index an earlier attempt made but Cloudflare did not list yet', async () => {
      const { cf, state } = fakeAccount()
      state.indexes.set('feedback-vectors', { dimensions: 256, metric: 'cosine', metadata: [{ propertyName: 'product_id', indexType: 'number' }] })
      state.unlistedMetadata.add('feedback-vectors/product_id')
      await install(cf, vectorPlan(), hooks())
      expect(state.indexes.get('feedback-vectors')!.metadata).toEqual([{ propertyName: 'product_id', indexType: 'number' }])
      expect(state.scripts.has('feedback')).toBe(true)
    })

    it('refuses an index that exists with another shape, before the script is uploaded', async () => {
      for (const existing of [{ dimensions: 1024, metric: 'cosine' }, { dimensions: 256, metric: 'euclidean' }]) {
        const { cf, state } = fakeAccount()
        state.indexes.set('feedback-vectors', { ...existing, metadata: [] })
        await expect(install(cf, vectorPlan(), hooks())).rejects.toThrow(/sudah ada dengan .* tidak bisa diubah/)
        expect(state.calls.some(call => call.startsWith('PUT'))).toBe(false)
        expect(state.indexes.get('feedback-vectors')).toEqual({ ...existing, metadata: [] })
      }
      const { cf, state } = fakeAccount()
      state.indexes.set('feedback-vectors', { dimensions: 256, metric: 'cosine', metadata: [{ propertyName: 'product_id', indexType: 'string' }] })
      await expect(install(cf, vectorPlan(), hooks())).rejects.toThrow(/product_id .* tipe string/)
    })

    it('stops a token without Vectorize before anything in the account changes', async () => {
      const { cf, state } = fakeAccount()
      state.vectorizeDenied = true
      await expect(install(cf, vectorPlan(), hooks())).rejects.toThrow(VECTORIZE_PERMISSION)
      expect(writes(state.calls)).toEqual([])
    })

    it('creates the index on the upgrade that first brings it', async () => {
      const { cf, state } = fakeAccount({ scripts: { feedback: 'v2' } })
      state.scripts.get('feedback')!.secrets = new Map([['AUTH_PEPPER', 'old'], ['SETTINGS_KEY', 'old'], ['GOBIZ_KEY', 'old'], [SETUP_CODE, 'old']])
      const next: Release = { ...VECTOR_RELEASE, version: '1.1.0' }
      const run = { ...hooks(), probe: async () => ({ status: 200, version: { usecase: 'resto', version: state.scripts.get('feedback')!.metadata ? '1.1.0' : '1.0.0', commit: 'x', migrations: ['0001_auth'] } }) }
      await install(cf, vectorPlan(next, { secrets: {} }), run)
      expect(state.indexes.has('feedback-vectors')).toBe(true)
      expect(state.scripts.get('feedback')!.secrets!.get('AUTH_PEPPER')).toBe('old')
    })
  })

  it('can be repeated after a failure: the script it uploaded is updated, not refused', async () => {
    const { cf, state } = fakeAccount()
    const plan = { accountId: ACCOUNT, workerName: 'resto', bundle: readBundle(releaseZip()), secrets: secrets(), ownScripts: new Set<string>() }
    state.failOnce = 'POST /accounts/:account/workers/scripts/resto/subdomain'
    await expect(install(cf, plan, hooks())).rejects.toThrow(/Mengaktifkan workers.dev gagal/)
    expect(plan.ownScripts.has('resto')).toBe(true)
    state.calls = []
    expect((await install(cf, plan, hooks())).live).toBe(true)
    expect(state.calls.filter(call => call.includes('assets/upload'))).toHaveLength(0)
    expect(state.scripts.get('resto')!.metadata!.migrations).toBeUndefined() // already at v2
  })

  it('creates a workers.dev subdomain for an account without one', async () => {
    const { cf, state } = fakeAccount({ subdomain: null })
    const result = await install(cf, { accountId: ACCOUNT, workerName: 'resto', bundle: readBundle(releaseZip()), secrets: secrets(), ownScripts: new Set() }, hooks())
    expect(state.subdomain).toMatch(/^resto-[0-9a-f]{4}$/)
    expect(result.host).toBe(`resto.${state.subdomain}.workers.dev`)
  })

  it('stops with a plain next step when the subdomain cannot be created', async () => {
    const { cf, state } = fakeAccount({ subdomain: null })
    const denied: typeof cf = async call => call.method === 'PUT' && call.path.endsWith('/workers/subdomain') ? { status: 403, success: false, errors: [], result: null } : cf(call)
    await expect(install(denied, { accountId: ACCOUNT, workerName: 'resto', bundle: readBundle(releaseZip()), secrets: secrets(), ownScripts: new Set() }, hooks())).rejects.toThrow(/Workers & Pages/)
    expect(state.scripts.has('resto')).toBe(false)
  })

  it('finishes without "live" when the app does not answer in time', async () => {
    const { cf } = fakeAccount()
    const result = await install(cf, { accountId: ACCOUNT, workerName: 'resto', bundle: readBundle(releaseZip()), secrets: secrets(), ownScripts: new Set() }, hooks(false))
    expect(result.live).toBe(false)
  })

  it('refuses an invalid Worker name before calling Cloudflare', async () => {
    const { cf, state } = fakeAccount()
    await expect(install(cf, { accountId: ACCOUNT, workerName: 'Resto_App', bundle: readBundle(releaseZip()), secrets: secrets(), ownScripts: new Set() }, hooks()))
      .rejects.toThrow(/huruf kecil/)
    expect(state.calls).toEqual([])
  })
})

describe('the member\'s Cloudflare connections', () => {
  const now = 1_000_000
  const OTHER = 'b'.repeat(32)
  const all = { r2: true, kv: true, zone: true, vectorize: true }
  const connection = (token: string, accounts: string[], changes: Partial<Connection> = {}): Connection => ({
    token: token.padEnd(24, 'x'), expiresAt: now + 3_600_000, via: 'token', remember: false, addedAt: now,
    accounts: accounts.map(id => ({ id, name: `akun ${id.slice(0, 1)}` })), can: Object.fromEntries(accounts.map(id => [id, all])), ...changes,
  })

  it('selects only an unambiguous account and never substitutes another for an explicit target', () => {
    const one = connection('one', [ACCOUNT]).accounts
    const both = connection('both', [ACCOUNT, OTHER]).accounts
    expect(selectAccount([])).toBe('')
    expect(selectAccount(one)).toBe(ACCOUNT)
    expect(selectAccount(both)).toBe('')
    expect(selectAccount(both, OTHER)).toBe(OTHER)
    expect(selectAccount(one, OTHER)).toBe('')
  })

  it('keeps one token per account: a newer one takes the accounts it reaches from older ones', () => {
    const first = connection('first', [ACCOUNT, OTHER])
    const second = connection('second', [OTHER], { addedAt: now + 1 })
    const list = withConnection([first], second)
    expect(list.map(entry => [entry.token.slice(0, 6), entry.accounts.map(account => account.id)])).toEqual([['firstx', [ACCOUNT]], ['second', [OTHER]]])
    expect(list[0]!.can).toEqual({ [ACCOUNT]: all })
    expect(withConnection(list, connection('third', [ACCOUNT, OTHER])).map(entry => entry.token.slice(0, 5))).toEqual(['third'])
  })

  it('reads well-formed connections only, expired ones included, and remembers API tokens only', () => {
    const kept = [connection('kept', [ACCOUNT], { expiresAt: now - 1 }), connection('oauth', [OTHER], { via: 'oauth', remember: true })]
    const parsed = parseConnections(JSON.stringify([...kept, { token: 'short', expiresAt: now, via: 'token', addedAt: now, accounts: [], can: {} }, { ...kept[0], via: 'other' }, { ...kept[0], accounts: [{ id: 'nope', name: 'x' }] }]))
    expect(parsed.map(entry => entry.token.slice(0, 5))).toEqual(['keptx', 'oauth'])
    expect(parsed[1]!.remember).toBe(false)
    expect(isActive(parsed[0]!, now)).toBe(false)
    expect(isActive(connection('a', [ACCOUNT], { expiresAt: now + 30_000 }), now)).toBe(false)
    for (const raw of [null, '', 'not json', '{}']) expect(parseConnections(raw)).toEqual([])
  })

  it('names the permissions a replacing token would take away', () => {
    expect(lostPermissions(all, { r2: true, kv: true, zone: false, vectorize: false })).toEqual(['zone', 'vectorize'])
    expect(lostPermissions({ r2: true, kv: false, zone: false, vectorize: false }, all)).toEqual([])
    expect(lostPermissions(undefined, undefined)).toEqual([])
  })

  it('tests what a token may do in each account it reaches', async () => {
    const paths: string[] = []
    const cf: Cf = async call => {
      paths.push(call.path)
      if (call.path.startsWith('/accounts?')) return { status: 200, success: true, result: [{ id: ACCOUNT, name: 'Toko', extra: 1 }], errors: [] }
      const denied = call.path.startsWith('/zones') || call.path.includes('/vectorize/')
      return { status: denied ? 403 : 200, success: !denied, result: [], errors: [] }
    }
    expect(await inspectToken(cf)).toEqual({ accounts: [{ id: ACCOUNT, name: 'Toko' }], can: { [ACCOUNT]: { r2: true, kv: true, zone: false, vectorize: false } } })
    expect(paths).toEqual(['/accounts?per_page=50', `/accounts/${ACCOUNT}/r2/buckets?per_page=1`, `/accounts/${ACCOUNT}/storage/kv/namespaces?per_page=1`, `/zones?account.id=${ACCOUNT}&per_page=1`, `/accounts/${ACCOUNT}/vectorize/v2/indexes`])
    await expect(inspectToken(async () => ({ status: 200, success: true, result: [], errors: [] }))).rejects.toThrow(/tidak punya akses/)
  })
})

describe('token vault', () => {
  const connection = (token: string, accountId: string, addedAt: number): Connection =>
    ({ token, expiresAt: addedAt + 86400_000, via: 'token', remember: true, accounts: [{ id: accountId, name: 'Toko' }], can: {}, addedAt })

  it('opens with the passphrase and member it was sealed for, and with nothing else', async () => {
    const salt = newSalt()
    const key = await deriveVaultKey('sandi brankas panjang', salt, 1000)
    const plain = JSON.stringify([connection('a'.repeat(40), ACCOUNT, 1)])
    const data = await sealVault(key, '7', plain)
    expect(data).toMatch(/^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/)
    expect(data).not.toContain('aaaa')
    expect(await openVault(await deriveVaultKey('sandi brankas panjang', salt, 1000), '7', { data })).toBe(plain)
    await expect(openVault(await deriveVaultKey('sandi lain sekali', salt, 1000), '7', { data })).rejects.toBeInstanceOf(WrongPassphrase)
    await expect(openVault(key, '8', { data })).rejects.toBeInstanceOf(WrongPassphrase)
  })

  it('merges two lists so the newest token wins each account', () => {
    const other = 'fedcba9876543210fedcba9876543210'
    const older = connection('o'.repeat(40), ACCOUNT, 1)
    const newer = connection('n'.repeat(40), ACCOUNT, 2)
    const elsewhere = connection('e'.repeat(40), other, 3)
    expect(merged([newer, elsewhere, older]).map(entry => entry.token)).toEqual([newer.token, elsewhere.token])
  })
})
