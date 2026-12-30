import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import { database } from '@/server/db'
import { callTool, tools, type ToolCaller } from '@/server/tools'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import { evaluateExpression } from './apps/expression'
import type { FlowDetail } from './contract'
import { buildFlowExport, type FlowTemplate } from './templates'

describe('Phase 4: Safe AST expression evaluator (no eval)', () => {
  it('evaluates arithmetic, ternary, boolean logic, nullish, and built-in functions', () => {
    expect(evaluateExpression('amount >= 100000 ? round(amount * 0.9) : amount', { amount: 250000 })).toBe(225000)
    expect(evaluateExpression('amount >= 100000 ? round(amount * 0.9) : amount', { amount: 50000 })).toBe(50000)
    expect(evaluateExpression('upper(trim(name)) + " #" + string(id)', { name: '  budi  ', id: 7 })).toBe('BUDI #7')
    expect(evaluateExpression('coalesce(nick, full, "Tamu")', { nick: '', full: 'Siti' })).toBe('Siti')
    expect(evaluateExpression('len(split(tags, ",")) == 3 && contains(tags, "vip")', { tags: 'baru,vip,aktif' })).toBe(true)
    expect(evaluateExpression('missing ?? 42', {})).toBe(42)
  })

  it('blocks prototype traversal, unknown functions, and division by zero', () => {
    expect(() => evaluateExpression('obj.__proto__', { obj: {} })).toThrow()
    expect(() => evaluateExpression('constructor', {})).toThrow()
    expect(() => evaluateExpression('eval("1+1")', {})).toThrow()
    expect(() => evaluateExpression('10 / 0', {})).toThrow()
  })
})

describe('Phase 4: Public Form trigger (/f/:token)', () => {
  it('returns 404 when draft, renders SSR form when active, validates required fields, and triggers actions', async () => {
    const { cookie, user } = await bootstrapAdmin('owner')
    const db = database(env)

    const created = await db.flowkitCreateFlow(user.id, { name: 'Kontak Publik' })
    if ('error' in created) throw new Error(created.error)
    const flow = created.flow

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'trigger',
      app_key: 'form',
      action_key: 'submission',
      parameters: {
        title: 'Formulir Kontak',
        description: 'Hubungi tim kami.',
        submitLabel: 'Kirim Pesan',
        successMessage: 'Pesan diterima dengan baik!',
        fields: [
          { name: 'nama', label: 'Nama', type: 'text', required: true },
          { name: 'usia', label: 'Usia', type: 'number', required: false },
        ],
      },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'datastore',
      action_key: 'setValue',
      parameters: { key: 'last_contact', value: '{{trigger.fields.nama}}' },
    })

    // Draft form is hidden (404)
    expect((await exports.default.fetch(new Request(`${ORIGIN}/f/${flow.hook_token}`))).status).toBe(404)

    // Activate flow
    await call(`/api/flowkit/flows/${flow.id}`, { method: 'PATCH', cookie, body: { status: 'active' } })

    // GET renders zero-JS HTML form
    const getRes = await exports.default.fetch(new Request(`${ORIGIN}/f/${flow.hook_token}`))
    expect(getRes.status).toBe(200)
    const html = await getRes.text()
    expect(html).toContain('Formulir Kontak')
    expect(html).toContain('name="nama"')
    expect(html).toContain('flowkit-form-submit')
    expect(html).toContain('min-height:44px')
    expect(html).toContain(':focus-visible')

    // Missing required field returns 400 with Indonesian error
    const missingBody = new URLSearchParams({ nama: '' })
    const badRes = await exports.default.fetch(new Request(`${ORIGIN}/f/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: missingBody,
    }))
    expect(badRes.status).toBe(400)
    expect(await badRes.text()).toContain('wajib diisi')

    // Valid submission renders thank-you and runs datastore action
    const okBody = new URLSearchParams({ nama: 'Dewi Lestari', usia: '29' })
    const okRes = await exports.default.fetch(new Request(`${ORIGIN}/f/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: okBody,
    }))
    expect(okRes.status).toBe(200)
    expect(await okRes.text()).toContain('Pesan diterima dengan baik!')

    const entries = await db.flowkitListDatastore(user.id)
    expect(entries.find(e => e.key === 'last_contact')?.value).toBe('Dewi Lestari')
  })
})

describe('Phase 4: Starter Templates, JSON Export/Import, MCP tools, and WebSocket auth', () => {
  it('imports a template, runs expression synchronously, exports cleanly, and enforces MCP ownership', async () => {
    const { cookie: ownerCookie } = await bootstrapAdmin('owner')
    const memberCookie = await accountSession(ownerCookie, 'member2')

    // Templates endpoint lists 4 starter templates
    const tplRes = await call('/api/flowkit/templates', { cookie: ownerCookie })
    expect(tplRes.status).toBe(200)
    const { templates } = await tplRes.json<{ templates: FlowTemplate[] }>()
    expect(templates).toHaveLength(4)

    const calcTpl = templates.find(t => t.id === 'webhook-expression-respond')!
    const impRes = await call('/api/flowkit/flows/import', {
      method: 'POST',
      cookie: ownerCookie,
      body: { version: calcTpl.version, name: calcTpl.name, steps: calcTpl.steps },
    })
    expect(impRes.status).toBe(201)
    const { flow } = await impRes.json<{ flow: FlowDetail }>()
    expect(flow.status).toBe('draft')
    expect(flow.steps).toHaveLength(3)

    // Export strips tokens & secrets
    const exported = buildFlowExport(flow)
    expect(JSON.stringify(exported)).not.toContain(flow.hook_token)

    // Activate imported template and invoke live sync webhook
    await call(`/api/flowkit/flows/${flow.id}`, { method: 'PATCH', cookie: ownerCookie, body: { status: 'active' } })
    const hookRes = await exports.default.fetch(new Request(`${ORIGIN}/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 200000 }),
    }))
    expect(hookRes.status).toBe(200)
    expect(await hookRes.json()).toEqual({ ok: true, original: 200000, final_amount: 180000 })

    // MCP tools: owner can list & trigger flow; another user gets not_found
    const db = database(env)
    const { user: ownerUser } = await (await call('/api/auth/me', { cookie: ownerCookie })).json<{ user: AuthUser }>()
    const { user: memberUser } = await (await call('/api/auth/me', { cookie: memberCookie })).json<{ user: AuthUser }>()
    const ownerCaller: ToolCaller = { user: ownerUser, grantId: 1, scopes: ['mcp:read', 'mcp:write'] }
    const otherCaller: ToolCaller = { user: memberUser, grantId: 2, scopes: ['mcp:read', 'mcp:write'] }

    const listResult = await callTool(tools, db, ownerCaller, 'flowkit.listFlows', {})
    expect(listResult.ok).toBe(true)
    if (listResult.ok) {
      expect((listResult.data as { flows: unknown[] }).flows).toHaveLength(1)
    }

    const trigResult = await callTool(tools, db, ownerCaller, 'flowkit.triggerFlow', { flowId: flow.id, payload: { amount: 150000 } })
    expect(trigResult.ok).toBe(true)
    if (trigResult.ok) {
      expect((trigResult.data as { status: string }).status).toBe('succeeded')
    }

    const otherTrig = await callTool(tools, db, otherCaller, 'flowkit.triggerFlow', { flowId: flow.id, payload: {} })
    expect(otherTrig.ok).toBe(false)
    if (!otherTrig.ok) {
      expect(otherTrig.code).toBe('not_found')
    }

    // WebSocket route requires auth (401) and Upgrade header (426)
    expect((await call('/api/flowkit/ws')).status).toBe(401)
    expect((await call('/api/flowkit/ws', { cookie: ownerCookie })).status).toBe(426)
  })
})
