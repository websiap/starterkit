import { afterEach, describe, expect, it } from 'vitest'
import { env, exports } from 'cloudflare:workers'
import type { AuthUser } from '@/features/auth/contract'
import type { McpScope } from '@/features/mcp/contract'
import { database } from '@/server/db'
import { callTool, tools, type ToolCaller, type ToolOutcome } from '@/server/tools'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import type { AdminApp, AdminInstallation, AdminTag, AppSettings, Installation, InstallationsSummary, Release } from './contract'

const BOTH: McpScope[] = ['mcp:read', 'mcp:write']

async function callerOf(cookie: string, scopes: McpScope[] = BOTH): Promise<ToolCaller> {
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser }>()
  return { user, grantId: 1, scopes }
}
const run = (who: ToolCaller, name: string, args?: unknown) => callTool(tools, database(env), who, name, args, env)
async function data<T>(who: ToolCaller, name: string, args?: unknown) {
  const outcome = await run(who, name, args)
  if (!outcome.ok) throw new Error(`${name} failed: ${outcome.code} ${outcome.message}`)
  return outcome.data as T
}
const failure = (outcome: ToolOutcome) => (outcome.ok ? null : outcome.code)

const makeRelease = (usecase: string, version: string, title = 'Resto'): Release => ({
  format: 1, usecase, version, commit: 'abc', title, description: `${title} untuk usaha Anda.`, workerName: usecase,
  migrations: [], secrets: [], r2Buckets: [], durableObjects: [], worker: { gzipBytes: 1000, freePlan: true },
})

async function putRelease(entry: Release, complete = true) {
  const prefix = `${entry.usecase}/${entry.version}/${entry.usecase}-${entry.version}`
  await env.RELEASES.put(`${prefix}.json`, JSON.stringify(entry))
  if (complete) {
    await env.RELEASES.put(`${prefix}.zip`, new Uint8Array([80, 75, 5, 6]))
    await env.RELEASES.put(`${prefix}.zip.sha256`, `${'ab'.repeat(32)}  ${entry.usecase}-${entry.version}.zip\n`)
  }
}

afterEach(async () => {
  const listed = await env.RELEASES.list()
  if (listed.objects.length) await env.RELEASES.delete(listed.objects.map(object => object.key))
})

describe('installer MCP tools', () => {
  it('lets admins manage tags, releases, notes, screenshots, and installations via MCP, and refuses members', async () => {
    const admin = await bootstrapAdmin()
    const memberCookie = await accountSession(admin.cookie, 'alice')
    const adminCaller = await callerOf(admin.cookie)
    const memberCaller = await callerOf(memberCookie)

    // Member cannot call any admin tool, only listInstallations
    for (const toolName of ['installer.listTags', 'installer.listReleases', 'installer.listAdminInstallations']) {
      expect(failure(await run(memberCaller, toolName)), toolName).toBe('forbidden')
    }
    for (const [toolName, args] of [
      ['installer.createTag', { name: 'Hobi' }],
      ['installer.saveRelease', { usecase: 'resto', visible: false }],
      ['installer.saveReleaseNotes', { usecase: 'resto', version: '1.0.0', notes: 'x' }],
      ['installer.removeReleaseScreenshot', { usecase: 'resto' }],
    ] as const) {
      expect(failure(await run(memberCaller, toolName, args)), toolName).toBe('forbidden')
    }
    expect(await data<{ installations: Installation[] }>(memberCaller, 'installer.listInstallations')).toEqual({ installations: [] })

    // Tag CRUD
    const initial = await data<{ tags: AdminTag[] }>(adminCaller, 'installer.listTags')
    expect(initial.tags.map(tag => tag.slug)).toEqual(['keluarga', 'pribadi', 'usaha', 'komunitas', 'pendidikan'])

    const created = await data<{ tag: AdminTag }>(adminCaller, 'installer.createTag', { name: 'Keuangan', pinned: false })
    expect(created.tag).toMatchObject({ slug: 'keuangan', name: 'Keuangan', icon: 'tag', pinned: false, appCount: 0 })
    expect(failure(await run(adminCaller, 'installer.createTag', { name: 'Keuangan' }))).toBe('conflict')

    const updated = await data<{ tag: AdminTag }>(adminCaller, 'installer.updateTag', { slug: 'keuangan', name: 'Keuangan Usaha', icon: 'banknote', sort: 5, pinned: true })
    expect(updated.tag).toMatchObject({ slug: 'keuangan', name: 'Keuangan Usaha', icon: 'banknote', sort: 5, pinned: true })

    // Release listing, publish, partial update, notes, and screenshot removal via MCP
    await putRelease({ ...makeRelease('resto', '1.0.0'), notes: 'Dari rilis.' })
    await putRelease(makeRelease('resto', '1.2.0'))
    await putRelease(makeRelease('resto', '1.3.0'), false) // incomplete: not selected by follow_latest

    const beforeSave = await data<{ apps: AdminApp[] }>(adminCaller, 'installer.listReleases')
    expect(beforeSave.apps).toHaveLength(1)
    expect(beforeSave.apps[0]).toMatchObject({ usecase: 'resto', versions: ['1.3.0', '1.2.0', '1.0.0'], latestCompleteVersion: '1.2.0', settings: null, notes: {} })

    // Cannot make visible without offered_version or follow_latest
    expect(failure(await run(adminCaller, 'installer.saveRelease', { usecase: 'resto', visible: true }))).toBe('invalid_input')
    // Cannot offer a missing version
    expect(failure(await run(adminCaller, 'installer.saveRelease', { usecase: 'resto', visible: true, offered_version: '9.9.9' }))).toBe('invalid_input')

    const published = await data<{ app: AppSettings }>(adminCaller, 'installer.saveRelease', {
      usecase: 'resto', visible: true, offered_version: '1.0.0', title: 'Kasir Resto', icon: 'utensils', tags: ['usaha'],
    })
    expect(published.app).toMatchObject({ visible: true, offered_version: '1.0.0', follow_latest: false, title: 'Kasir Resto', icon: 'utensils', tags: ['usaha'] })

    // Partial update switches to follow_latest without wiping title, icon, or tags
    const followed = await data<{ app: AppSettings }>(adminCaller, 'installer.saveRelease', { usecase: 'resto', follow_latest: true })
    expect(followed.app).toMatchObject({ visible: true, follow_latest: true, title: 'Kasir Resto', icon: 'utensils', tags: ['usaha'] })

    // Release notes CRUD
    expect(failure(await run(adminCaller, 'installer.saveReleaseNotes', { usecase: 'resto', version: '9.9.9', notes: 'x' }))).toBe('not_found')
    expect(await data<{ saved: boolean }>(adminCaller, 'installer.saveReleaseNotes', { usecase: 'resto', version: '1.2.0', notes: '  Perbaikan cetak struk.  ' })).toEqual({ saved: true })

    // Screenshot upload via HTTP, then removal via MCP
    const form = new FormData()
    form.append('file', new File([new Uint8Array([1, 2, 3])], 'layar.png', { type: 'image/png' }))
    expect((await exports.default.fetch(new Request(`${ORIGIN}/api/admin/releases/resto/screenshot`, { method: 'POST', body: form, headers: { Origin: ORIGIN, Cookie: admin.cookie } }))).status).toBe(201)
    expect(await data<{ removed: boolean }>(adminCaller, 'installer.removeReleaseScreenshot', { usecase: 'resto' })).toEqual({ removed: true })
    expect((await call('/api/media/resto/screenshot')).status).toBe(404)

    const afterNotes = await data<{ apps: AdminApp[] }>(adminCaller, 'installer.listReleases')
    expect(afterNotes.apps[0]!.notes).toEqual({ '1.2.0': 'Perbaikan cetak struk.' })
    expect(afterNotes.apps[0]!.packageNotes).toEqual({ '1.0.0': 'Dari rilis.' })
    expect(afterNotes.apps[0]!.settings?.screenshot_key).toBeNull()

    // setAppTags + listApps + listAdminInstallations
    const assigned = await data<{ app: AppSettings }>(adminCaller, 'installer.setAppTags', { usecase: 'resto', tags: ['usaha', 'keuangan'] })
    expect(assigned.app.tags).toEqual(['usaha', 'keuangan'])
    expect(failure(await run(adminCaller, 'installer.setAppTags', { usecase: 'resto', tags: ['tidak-ada'] }))).toBe('invalid_input')
    expect(failure(await run(adminCaller, 'installer.setAppTags', { usecase: 'belum-ada', tags: ['usaha'] }))).toBe('not_found')

    const apps = await data<{ apps: AppSettings[] }>(adminCaller, 'installer.listApps')
    expect(apps.apps.map(app => [app.usecase, app.tags])).toEqual([['resto', ['usaha', 'keuangan']]])
    expect(await data<{ installations: AdminInstallation[]; summary: InstallationsSummary }>(adminCaller, 'installer.listAdminInstallations', { limit: 10 })).toEqual({ installations: [], summary: [] })

    // Read-only scope cannot write
    const readOnly = await callerOf(admin.cookie, ['mcp:read'])
    expect(failure(await run(readOnly, 'installer.createTag', { name: 'Baru' }))).toBe('insufficient_scope')
    expect(failure(await run(readOnly, 'installer.saveRelease', { usecase: 'resto', visible: false }))).toBe('insufficient_scope')

    expect(await data<{ deleted: boolean }>(adminCaller, 'installer.deleteTag', { slug: 'keuangan' })).toEqual({ deleted: true })
    expect(failure(await run(adminCaller, 'installer.deleteTag', { slug: 'keuangan' }))).toBe('not_found')
  })
})
