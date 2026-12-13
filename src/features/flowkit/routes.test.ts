import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import type { AppMeta, Connection, DatastoreEntry, Execution, ExecutionDetail, Flow, FlowDetail, Folder, Step } from './contract'

describe('Flowkit management API routes & public landing', () => {
  it('renders public landing at / and requires authentication for /api/flowkit/*', async () => {
    const landing = await call('/')
    expect(landing.status).toBe(200)
    const html = await landing.text()
    expect(html).toContain('Masuk ke Flowkit')

    const anon = await call('/api/flowkit/flows')
    expect(anon.status).toBe(401)
  })

  it('supports full folder, flow, step, test-step, execution, connection, and datastore lifecycle with ownership isolation', async () => {
    const { cookie: ownerCookie } = await bootstrapAdmin('owner')
    const memberCookie = await accountSession(ownerCookie, 'budi')

    // 1. Catalog returns all 17 apps (9 core + 8 integrations)
    const catRes = await call('/api/flowkit/catalog', { cookie: ownerCookie })
    expect(catRes.status).toBe(200)
    const { apps } = await catRes.json<{ apps: AppMeta[] }>()
    expect(apps.map(a => a.key).sort()).toEqual([
      'ai', 'datastore', 'delay', 'discord', 'email', 'expression', 'filter', 'form', 'formatter', 'http',
      'rss', 'scheduler', 'sheets', 'slack', 'telegram', 'webhook', 'whatsapp',
    ])

    // 2. Folder CRUD
    const folderRes = await call('/api/flowkit/folders', { method: 'POST', cookie: ownerCookie, body: { name: 'Penjualan' } })
    expect(folderRes.status).toBe(201)
    const { folder } = await folderRes.json<{ folder: Folder }>()
    expect(folder.name).toBe('Penjualan')

    // 3. Flow + Steps CRUD + Test Step
    const flowRes = await call('/api/flowkit/flows', {
      method: 'POST',
      cookie: ownerCookie,
      body: { name: 'Order HTTP', folder_id: folder.id },
    })
    expect(flowRes.status).toBe(201)
    const { flow } = await flowRes.json<{ flow: Flow }>()

    const trigRes = await call(`/api/flowkit/flows/${flow.id}/steps`, {
      method: 'POST',
      cookie: ownerCookie,
      body: {
        type: 'trigger',
        app_key: 'webhook',
        action_key: 'catchRawWebhook',
        parameters: { workSynchronously: true },
      },
    })
    expect(trigRes.status).toBe(201)
    const { step: triggerStep } = await trigRes.json<{ step: Step }>()

    const fmtRes = await call(`/api/flowkit/flows/${flow.id}/steps`, {
      method: 'POST',
      cookie: ownerCookie,
      body: {
        type: 'action',
        app_key: 'formatter',
        action_key: 'text',
        parameters: { transform: 'uppercase', input: '{{trigger.body.code}}' },
      },
    })
    expect(fmtRes.status).toBe(201)
    const { step: fmtStep } = await fmtRes.json<{ step: Step }>()

    const respondRes = await call(`/api/flowkit/flows/${flow.id}/steps`, {
      method: 'POST',
      cookie: ownerCookie,
      body: {
        type: 'action',
        app_key: 'webhook',
        action_key: 'respondWith',
        parameters: { statusCode: 200, body: { upper: '{{step1.result}}' } },
      },
    })
    const { step: respondStep } = await respondRes.json<{ step: Step }>()

    // Reorder action steps and restore order
    const swapRes = await call(`/api/flowkit/flows/${flow.id}/steps/reorder`, {
      method: 'POST',
      cookie: ownerCookie,
      body: { stepIds: [respondStep.id, fmtStep.id] },
    })
    expect(swapRes.status).toBe(200)
    const swapped = await swapRes.json<{ steps: Step[] }>()
    expect(swapped.steps.map(s => s.id)).toEqual([triggerStep.id, respondStep.id, fmtStep.id])

    const restoreRes = await call(`/api/flowkit/flows/${flow.id}/steps/reorder`, {
      method: 'POST',
      cookie: ownerCookie,
      body: { stepIds: [fmtStep.id, respondStep.id] },
    })
    expect(restoreRes.status).toBe(200)

    // Test trigger & formatter step via API
    const testTrig = await call(`/api/flowkit/flows/${flow.id}/steps/${triggerStep.id}/test`, {
      method: 'POST',
      cookie: ownerCookie,
      body: { sampleBody: { code: 'promo-123' } },
    })
    expect(testTrig.status).toBe(200)

    const testFmt = await call(`/api/flowkit/flows/${flow.id}/steps/${fmtStep.id}/test`, {
      method: 'POST',
      cookie: ownerCookie,
      body: {},
    })
    expect(testFmt.status).toBe(200)
    expect(await testFmt.json()).toEqual({ ok: true, kind: 'ok', output: { result: 'PROMO-123' } })

    // Activate flow and trigger via /api/hooks/:token
    const actRes = await call(`/api/flowkit/flows/${flow.id}`, {
      method: 'PATCH',
      cookie: ownerCookie,
      body: { status: 'active' },
    })
    expect(actRes.status).toBe(200)

    const hookRes = await exports.default.fetch(new Request(`${ORIGIN}/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'halo-dunia' }),
    }))
    expect(hookRes.status).toBe(200)
    expect(await hookRes.json()).toEqual({ upper: 'HALO-DUNIA' })

    // Executions list & detail
    const execsRes = await call(`/api/flowkit/executions?flowId=${flow.id}`, { cookie: ownerCookie })
    expect(execsRes.status).toBe(200)
    const { executions } = await execsRes.json<{ executions: Execution[] }>()
    expect(executions).toHaveLength(1)
    expect(executions[0]!.status).toBe('succeeded')

    const execDetailRes = await call(`/api/flowkit/executions/${executions[0]!.id}`, { cookie: ownerCookie })
    expect(execDetailRes.status).toBe(200)
    const { execution } = await execDetailRes.json<{ execution: ExecutionDetail }>()
    expect(execution.steps).toHaveLength(3)

    // 4. Connection CRUD (never leaks secret)
    const connRes = await call('/api/flowkit/connections', {
      method: 'POST',
      cookie: ownerCookie,
      body: { app_key: 'http', name: 'Token Internal', credentials: { token: 'secret_abc_7890' } },
    })
    expect(connRes.status).toBe(201)
    const { connection } = await connRes.json<{ connection: Connection }>()
    expect(JSON.stringify(connection)).not.toContain('secret_abc_7890')

    // 5. Datastore PUT/GET/DELETE
    const putDs = await call('/api/flowkit/datastore', {
      method: 'PUT',
      cookie: ownerCookie,
      body: { key: 'counter', value: 42 },
    })
    expect(putDs.status).toBe(200)
    const listDs = await call('/api/flowkit/datastore', { cookie: ownerCookie })
    const { entries } = await listDs.json<{ entries: DatastoreEntry[] }>()
    expect(entries).toHaveLength(1)
    expect(entries[0]!.value).toBe(42)

    // 6. Ownership isolation: another account gets 404 on owner's flow, execution, connection, datastore
    expect((await call(`/api/flowkit/flows/${flow.id}`, { cookie: memberCookie })).status).toBe(404)
    expect((await call(`/api/flowkit/executions/${executions[0]!.id}`, { cookie: memberCookie })).status).toBe(404)
    expect((await call(`/api/flowkit/connections/${connection.id}`, { method: 'DELETE', cookie: memberCookie })).status).toBe(404)
    expect((await call('/api/flowkit/datastore/counter', { method: 'DELETE', cookie: memberCookie })).status).toBe(404)

    // Owner detail still intact
    const detailRes = await call(`/api/flowkit/flows/${flow.id}`, { cookie: ownerCookie })
    const { flow: detail } = await detailRes.json<{ flow: FlowDetail }>()
    expect(detail.steps).toHaveLength(3)
  })
})
