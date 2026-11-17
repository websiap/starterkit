import { afterEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Release } from './contract'

const release = (usecase: string, version: string, title: string | null): Release => ({
  format: 1, usecase, version, commit: 'abc', title, description: title && `${title} untuk usaha Anda.`, workerName: usecase,
  migrations: ['0001_auth'], secrets: [], r2Buckets: [], durableObjects: [{ name: 'DB', class_name: 'X' }], worker: { gzipBytes: 1000, freePlan: true },
})

async function publish(entry: Release) {
  const prefix = `${entry.usecase}/${entry.version}/${entry.usecase}-${entry.version}`
  await env.RELEASES.put(`${prefix}.json`, JSON.stringify(entry))
  await env.RELEASES.put(`${prefix}.zip`, new Uint8Array([80, 75, 5, 6]))
  await env.RELEASES.put(`${prefix}.zip.sha256`, `${'ab'.repeat(32)}  ${entry.usecase}-${entry.version}.zip\n`)
}

afterEach(async () => {
  const listed = await env.RELEASES.list()
  if (listed.objects.length) await env.RELEASES.delete(listed.objects.map(object => object.key))
})

describe('GET /api/releases', () => {
  it('lists the latest version of each usecase with a title, by title', async () => {
    await publish(release('resto', '1.2.0', 'Resto'))
    await publish(release('resto', '1.10.0', 'Resto'))
    await publish(release('resto', '1.9.9', 'Resto'))
    await publish(release('cms', '0.1.0', 'CMS'))
    await publish(release('absensi', '1.0.0', null)) // not opted in (no src/project/installer.json)
    await env.RELEASES.put('resto/2.0.0/notes.json', '{}') // not a release.json name
    const response = await call('/api/releases')
    expect(response.status).toBe(200)
    const { releases } = await response.json<{ releases: Release[] }>()
    expect(releases.map(entry => `${entry.usecase}@${entry.version}`)).toEqual(['cms@0.1.0', 'resto@1.10.0'])
  })

  it('is an empty list without releases', async () => {
    expect(await (await call('/api/releases')).json()).toEqual({ releases: [] })
  })
})

describe('GET /api/releases/:usecase/:version/zip', () => {
  it('streams the zip with its SHA-256', async () => {
    await publish(release('resto', '1.0.0', 'Resto'))
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/releases/resto/1.0.0/zip', { cookie })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/zip')
    expect(response.headers.get('x-release-sha256')).toBe('ab'.repeat(32))
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([80, 75, 5, 6]))
  })

  it('answers 404 for a missing release or a malformed name', async () => {
    await publish(release('resto', '1.0.0', 'Resto'))
    const { cookie } = await bootstrapAdmin()
    for (const path of ['resto/1.0.1', 'cms/1.0.0', 'resto/1.0', 'Resto/1.0.0']) {
      expect((await call(`/api/releases/${path}/zip`, { cookie })).status).toBe(404)
    }
  })
})
