import { describe, expect, it } from 'vitest'
import wrangler from '../wrangler.jsonc?raw'
import durableObjects from '../src/durable-objects.ts?raw'
import packageJson from '../package.json?raw'
import appConfig from '../src/app.config.ts?raw'
import { applyIdentity, defaultClassName, identityProblems, isWorkerName, readIdentity, type IdentityFiles } from '../scripts/lib/project-identity'

const real: IdentityFiles = { wrangler, durableObjects, packageJson, appConfig }

const starter: IdentityFiles = {
  wrangler: `{
  // comment
  "name": "starter",
  "durable_objects": {
    "bindings": [{ "name": "DB", "class_name": "Db" }]
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Db"] }]
}`,
  durableObjects: "// header\nexport { Db } from '@/server/db'\n",
  packageJson: '{\n  "name": "starter",\n  "type": "module"\n}\n',
  appConfig: "export const APP_NAME = 'Starter'\n",
}

describe('this branch', () => {
  it('exports the Durable Object under the class_name wrangler.jsonc binds to DB, and v1 creates it', () => {
    expect(identityProblems(real)).toEqual([])
  })
})

describe('applyIdentity', () => {
  it('renames the Worker, the class alias, the v1 migration, the package, and APP_NAME', () => {
    const next = applyIdentity(starter, { worker: 'qris-bridge', dbClass: 'QrisBridgeDb', appName: "Qris's Bridge" })
    expect(readIdentity(next)).toEqual({
      worker: 'qris-bridge', dbClass: 'QrisBridgeDb', exportedAs: 'QrisBridgeDb', v1Classes: ['QrisBridgeDb'],
      packageName: 'qris-bridge', appName: "Qris's Bridge",
    })
    expect(next.durableObjects).toBe("// header\nexport { Db as QrisBridgeDb } from '@/server/db'\n")
    expect(next.wrangler).toContain('// comment')
    expect(identityProblems(next)).toEqual([])
  })

  it('leaves APP_NAME alone without appName, and is idempotent', () => {
    const once = applyIdentity(starter, { worker: 'absensi', dbClass: 'AbsensiDb' })
    expect(once.appConfig).toBe(starter.appConfig)
    expect(applyIdentity(once, { worker: 'absensi', dbClass: 'AbsensiDb' })).toEqual(once)
  })

  it('goes back to the plain export for Db', () => {
    const named = applyIdentity(starter, { worker: 'absensi', dbClass: 'AbsensiDb' })
    expect(applyIdentity(named, { worker: 'starter', dbClass: 'Db' })).toEqual(starter)
  })

  it('keeps other classes in the v1 migration', () => {
    const files = { ...starter, wrangler: starter.wrangler.replace('["Db"]', '["Chat", "Db"]') }
    expect(readIdentity(applyIdentity(files, { worker: 'meal-helper', dbClass: 'MealHelperDb' })).v1Classes).toEqual(['Chat', 'MealHelperDb'])
  })

  it('rejects invalid names and files it does not recognize', () => {
    expect(() => applyIdentity(starter, { worker: 'My App', dbClass: 'MyAppDb' })).toThrow(/Worker name/)
    expect(() => applyIdentity(starter, { worker: 'my-app', dbClass: 'my-app' })).toThrow(/class name/)
    expect(() => applyIdentity({ ...starter, durableObjects: "export { Db } from './db'\n" }, { worker: 'my-app', dbClass: 'MyAppDb' })).toThrow(/durable-objects/)
  })
})

describe('identityProblems', () => {
  it('reports an export that does not match class_name, and a v1 migration without the class', () => {
    expect(identityProblems({ ...starter, durableObjects: "export { Db as OtherDb } from '@/server/db'\n" })).toEqual([
      'src/durable-objects.ts exports the class as OtherDb, but wrangler.jsonc binds DB to class_name Db.',
    ])
    expect(identityProblems({ ...starter, wrangler: starter.wrangler.replace('["Db"]', '["OldDb"]') })).toHaveLength(1)
  })
})

describe('names', () => {
  it('derives the class name from the Worker name', () => {
    expect(defaultClassName('qris-bridge')).toBe('QrisBridgeDb')
    expect(defaultClassName('absensi')).toBe('AbsensiDb')
  })

  it('accepts Worker names Cloudflare accepts', () => {
    expect(['a', 'my-app', 'app2'].every(isWorkerName)).toBe(true)
    expect(['', '-app', 'app-', 'My-App', 'a_b', 'a'.repeat(64)].some(isWorkerName)).toBe(false)
  })
})
