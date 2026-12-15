import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import type { McpScope } from '@/features/mcp/contract'
import { database } from '@/server/db'
import { callTool, tools, type ToolCaller, type ToolOutcome } from '@/server/tools'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { AdminTag, AppSettings, Installation, Release } from './contract'

const BOTH: McpScope[] = ['mcp:read', 'mcp:write']

async function callerOf(cookie: string, scopes: McpScope[] = BOTH): Promise<ToolCaller> {
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser }>()
  return { user, grantId: 1, scopes }
}
const run = (who: ToolCaller, name: string, args?: unknown) => callTool(tools, database(env), who, name, args)
async function data<T>(who: ToolCaller, name: string, args?: unknown) {
  const outcome = await run(who, name, args)
  if (!outcome.ok) throw new Error(`${name} failed: ${outcome.code} ${outcome.message}`)
  return outcome.data as T
}
const failure = (outcome: ToolOutcome) => (outcome.ok ? null : outcome.code)

describe('installer MCP tools', () => {
  it('lets admins manage tags and app tag assignments via MCP, and refuses members', async () => {
    const admin = await bootstrapAdmin()
    const memberCookie = await accountSession(admin.cookie, 'alice')
    const adminCaller = await callerOf(admin.cookie)
    const memberCaller = await callerOf(memberCookie)

    // Member cannot call admin tag/app tools, only listInstallations
    expect(failure(await run(memberCaller, 'installer.listTags'))).toBe('forbidden')
    expect(failure(await run(memberCaller, 'installer.createTag', { name: 'Hobi' }))).toBe('forbidden')
    expect(await data<{ installations: Installation[] }>(memberCaller, 'installer.listInstallations')).toEqual({ installations: [] })

    // Admin lists seeded tags and creates/updates/deletes a tag
    const initial = await data<{ tags: AdminTag[] }>(adminCaller, 'installer.listTags')
    expect(initial.tags.map(tag => tag.slug)).toEqual(['keluarga', 'pribadi', 'usaha', 'komunitas', 'pendidikan'])

    const created = await data<{ tag: AdminTag }>(adminCaller, 'installer.createTag', { name: 'Keuangan', pinned: false })
    expect(created.tag).toMatchObject({ slug: 'keuangan', name: 'Keuangan', icon: 'tag', pinned: false, appCount: 0 })
    expect(failure(await run(adminCaller, 'installer.createTag', { name: 'Keuangan' }))).toBe('conflict')

    const updated = await data<{ tag: AdminTag }>(adminCaller, 'installer.updateTag', { slug: 'keuangan', name: 'Keuangan Usaha', icon: 'banknote', sort: 5, pinned: true })
    expect(updated.tag).toMatchObject({ slug: 'keuangan', name: 'Keuangan Usaha', icon: 'banknote', sort: 5, pinned: true })

    // Publish an app through admin HTTP, then assign tags via MCP
    const release: Release = {
      format: 1, usecase: 'resto', version: '1.0.0', commit: 'abc', title: 'Resto', description: 'Kasir', workerName: 'resto',
      migrations: [], secrets: [], r2Buckets: [], durableObjects: [], worker: { gzipBytes: 1, freePlan: true },
    }
    await env.RELEASES.put('resto/1.0.0/resto-1.0.0.json', JSON.stringify(release))
    await call('/api/admin/releases/resto', {
      method: 'PUT', cookie: admin.cookie,
      body: { visible: true, offered_version: '1.0.0', title: null, description: null, sort: 0, featured: false, icon: 'store', tags: ['usaha'] },
    })

    const assigned = await data<{ app: AppSettings }>(adminCaller, 'installer.setAppTags', { usecase: 'resto', tags: ['usaha', 'keuangan'] })
    expect(assigned.app.tags).toEqual(['usaha', 'keuangan'])
    expect(failure(await run(adminCaller, 'installer.setAppTags', { usecase: 'resto', tags: ['tidak-ada'] }))).toBe('invalid_input')
    expect(failure(await run(adminCaller, 'installer.setAppTags', { usecase: 'belum-ada', tags: ['usaha'] }))).toBe('not_found')

    const apps = await data<{ apps: AppSettings[] }>(adminCaller, 'installer.listApps')
    expect(apps.apps.map(app => [app.usecase, app.tags])).toEqual([['resto', ['usaha', 'keuangan']]])

    // Read-only scope cannot write tags
    const readOnly = await callerOf(admin.cookie, ['mcp:read'])
    expect(failure(await run(readOnly, 'installer.createTag', { name: 'Baru' }))).toBe('insufficient_scope')

    expect(await data<{ deleted: boolean }>(adminCaller, 'installer.deleteTag', { slug: 'keuangan' })).toEqual({ deleted: true })
    expect(failure(await run(adminCaller, 'installer.deleteTag', { slug: 'keuangan' }))).toBe('not_found')
  })
})
