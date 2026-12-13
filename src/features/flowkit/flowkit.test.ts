import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, ORIGIN } from '../../../tests/helpers'
import { assertSafeUrl } from './apps/ssrf'
import { hmacSha256Hex } from './crypto'
import { buildScope, resolveValue } from './template'

afterEach(() => {
  vi.restoreAllMocks()
})

function hookRequest(path: string, init: RequestInit = {}) {
  return exports.default.fetch(new Request(`${ORIGIN}${path}`, init))
}

describe('Flowkit template resolver (eval-free)', () => {
  it('preserves native types for standalone expressions and interpolates inline strings', () => {
    const scope = buildScope([
      {
        stepId: 10,
        position: 0,
        output: {
          body: {
            email: 'budi@contoh.id',
            amount: 250000,
            paid: true,
            items: [{ sku: 'A-1', qty: 3 }],
          },
          headers: { 'x-shop-id': 'shop-9' },
        },
      },
      { stepId: 11, position: 1, output: { result: '250.000' } },
    ])

    expect(resolveValue('{{trigger.body.amount}}', scope)).toBe(250000)
    expect(resolveValue('{{trigger.body.paid}}', scope)).toBe(true)
    expect(resolveValue('{{trigger.body.items[0]}}', scope)).toEqual({ sku: 'A-1', qty: 3 })
    expect(resolveValue('{{trigger.headers["x-shop-id"]}}', scope)).toBe('shop-9')
    expect(resolveValue('Order {{trigger.body.items[0].sku}} Rp {{step1.result}} ({{step_10.body.email}})', scope))
      .toBe('Order A-1 Rp 250.000 (budi@contoh.id)')
    expect(resolveValue('Missing: {{trigger.body.nope}}', scope)).toBe('Missing: ')
  })

  it('blocks prototype traversal', () => {
    const scope = buildScope([{ stepId: 1, position: 0, output: { a: 1 } }])
    expect(resolveValue('{{trigger.__proto__}}', scope)).toBeUndefined()
    expect(resolveValue('{{trigger.constructor}}', scope)).toBeUndefined()
    expect(resolveValue('{{constructor.prototype}}', scope)).toBeUndefined()
  })
})

describe('Flowkit SSRF guard', () => {
  it('blocks loopback, private RFC1918, metadata, and numeric IPs', () => {
    for (const bad of [
      'http://localhost/admin',
      'http://127.0.0.1:8787/',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/secret',
      'http://172.16.0.5/secret',
      'http://192.168.1.1/router',
      'http://[::1]/secret',
      'http://2130706433/',
      'http://metadata.google.internal/',
      'file:///etc/passwd',
      'https://user:pass@api.example.com/',
    ]) {
      expect(() => assertSafeUrl(bad)).toThrow()
    }
    expect(assertSafeUrl('https://api.example.com/v1/orders').hostname).toBe('api.example.com')
  })
})

describe('Flowkit connections, ownership & encryption', () => {
  it('encrypts credentials with SETTINGS_KEY, masks API output, and isolates users', async () => {
    const { cookie, user: owner } = await bootstrapAdmin('owner')
    await accountSession(cookie, 'member1')

    const db = database(env)
    const conn = await db.flowkitCreateConnection(owner.id, {
      app_key: 'http',
      name: 'API Toko',
      credentials: { apiKey: 'super-secret-token-9999' },
    })

    // Returned connection never contains raw secret
    expect(JSON.stringify(conn)).not.toContain('super-secret-token-9999')
    expect((conn.meta as { masked: Record<string, string> }).masked.apiKey).toBe('••••9999')

    // Stored column is AES-GCM ciphertext v1:...
    const main = env.DB.get(env.DB.idFromName('main'))
    const rawEnc = await runInDurableObject(main, (_inst, state) =>
      state.storage.sql.exec<{ credentials_enc: string }>('SELECT credentials_enc FROM flowkit_connections WHERE id = ?', conn.id).one().credentials_enc,
    )
    expect(rawEnc.startsWith('v1:')).toBe(true)
    expect(rawEnc).not.toContain('super-secret-token-9999')

    // Another user cannot see or delete owner's connection
    const otherUserId = owner.id + 1
    expect(await db.flowkitListConnections(otherUserId)).toEqual([])
    expect(await db.flowkitDeleteConnection(otherUserId, conn.id)).toBe(false)
    expect(await db.flowkitDeleteConnection(owner.id, conn.id)).toBe(true)
  })
})

describe('Flowkit sync webhook, filter, formatter, respondWith, and HMAC verification', () => {
  it('captures draft payloads, verifies HMAC-SHA256, filters non-matching, and responds synchronously', async () => {
    const { user } = await bootstrapAdmin('owner')
    const db = database(env)

    const created = await db.flowkitCreateFlow(user.id, {
      name: 'Order Sync',
      hook_secret: 'whsec_test_12345',
    })
    if ('error' in created) throw new Error(created.error)
    const flow = created.flow

    const trigger = await db.flowkitAddStep(user.id, flow.id, {
      type: 'trigger',
      app_key: 'webhook',
      action_key: 'catchRawWebhook',
      parameters: {
        workSynchronously: true,
        verifyMode: 'hmac-sha256',
        verifyHeader: 'x-signature',
      },
    })
    if ('error' in trigger) throw new Error(trigger.error)

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'filter',
      action_key: 'continueIf',
      parameters: {
        combinator: 'and',
        rules: [
          { left: '{{trigger.body.status}}', operator: 'equals', right: 'paid' },
          { left: '{{trigger.body.amount}}', operator: 'gte', right: 50000 },
        ],
      },
    })

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'formatter',
      action_key: 'number',
      parameters: {
        operation: 'format',
        a: '{{trigger.body.amount}}',
        locale: 'id-ID',
      },
    })

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'webhook',
      action_key: 'respondWith',
      parameters: {
        statusCode: 201,
        headers: { 'x-flowkit-order': '{{trigger.body.order_id}}' },
        body: { ok: true, formatted: '{{step2.result}}', order: '{{trigger.body.order_id}}' },
      },
    })

    // Draft mode captures sample payload onto trigger.last_test without running actions
    const captureRes = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_id: 'ORD-0', status: 'paid', amount: 120000 }),
    })
    expect(captureRes.status).toBe(202)
    expect(await captureRes.json()).toEqual({ ok: true, captured: true })
    const detailDraft = await db.flowkitGetFlow(user.id, flow.id)
    expect((detailDraft!.steps[0]!.last_test as { body: { order_id: string } }).body.order_id).toBe('ORD-0')

    // Test single step (formatter) using captured sample
    const testedFilter = await db.flowkitTestStep(user.id, flow.id, detailDraft!.steps[1]!.id)
    expect(testedFilter).toEqual({ ok: true, kind: 'ok', output: { matched: true, combinator: 'and', evaluated: 2 } })

    // Activate flow
    const activated = await db.flowkitUpdateFlow(user.id, flow.id, { status: 'active' })
    if ('error' in activated) throw new Error(activated.error)

    // Invalid HMAC rejected with 401
    const rawOk = JSON.stringify({ order_id: 'ORD-1', status: 'paid', amount: 250000 })
    const badSigRes = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-signature': 'sha256=deadbeef' },
      body: rawOk,
    })
    expect(badSigRes.status).toBe(401)

    // Valid HMAC + matching filter returns 201 custom response
    const validSig = await hmacSha256Hex('whsec_test_12345', rawOk)
    const okRes = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-signature': `sha256=${validSig}` },
      body: rawOk,
    })
    expect(okRes.status).toBe(201)
    expect(okRes.headers.get('x-flowkit-order')).toBe('ORD-1')
    expect(await okRes.json()).toEqual({ ok: true, formatted: '250.000', order: 'ORD-1' })

    // Non-matching filter halts pipeline with 422
    const rawLow = JSON.stringify({ order_id: 'ORD-2', status: 'paid', amount: 10000 })
    const lowSig = await hmacSha256Hex('whsec_test_12345', rawLow)
    const filteredRes = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-signature': `sha256=${lowSig}` },
      body: rawLow,
    })
    expect(filteredRes.status).toBe(422)

    const executions = await db.flowkitListExecutions(user.id, flow.id)
    expect(executions.map(e => e.status)).toEqual(['filtered', 'succeeded'])
  })
})

describe('Flowkit async webhook, datastore, delay + alarm resume, and HTTP action', () => {
  it('queues async webhook, suspends on delay, resumes via alarm, and sends HTTP request', async () => {
    const { user } = await bootstrapAdmin('owner')
    const db = database(env)

    const created = await db.flowkitCreateFlow(user.id, { name: 'Follow-up Delay' })
    if ('error' in created) throw new Error(created.error)
    const flow = created.flow

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'trigger',
      app_key: 'webhook',
      action_key: 'catchRawWebhook',
      parameters: { workSynchronously: false },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'datastore',
      action_key: 'setValue',
      parameters: { key: 'last_customer', value: '{{trigger.body.name}}' },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'delay',
      action_key: 'delayFor',
      parameters: { amount: 10, unit: 'minutes' },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'datastore',
      action_key: 'getValue',
      parameters: { key: 'last_customer' },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'http',
      action_key: 'customRequest',
      parameters: {
        method: 'POST',
        url: 'https://api.example.com/notify',
        bodyType: 'json',
        body: { customer: '{{step3.value}}' },
      },
    })

    await db.flowkitUpdateFlow(user.id, flow.id, { status: 'active' })

    const sent: { url: string; body: string }[] = []
    const realFetch = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === 'https://api.example.com/notify') {
        sent.push({ url, body: String(init?.body ?? '') })
        return Promise.resolve(Response.json({ delivered: true }, { status: 200 }))
      }
      return realFetch(input, init)
    })

    // 1. Trigger async webhook → 202 queued
    const res = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Siti' }),
    })
    expect(res.status).toBe(202)
    expect(await res.json()).toEqual({ ok: true, queued: true })

    // 2. First alarm tick runs trigger + datastore.setValue + delay → execution enters waiting
    const now = Date.now()
    const tick1 = await db.flowkitRunDueJobs(now + 100)
    expect(tick1.processed).toBe(1)
    expect(sent).toHaveLength(0)

    const execsAfterTick1 = await db.flowkitListExecutions(user.id, flow.id)
    expect(execsAfterTick1).toHaveLength(1)
    expect(execsAfterTick1[0]!.status).toBe('waiting')

    // 3. Second alarm tick after 11 minutes resumes from step 3 (getValue) + step 4 (HTTP)
    const tick2 = await db.flowkitRunDueJobs(now + 11 * 60_000)
    expect(tick2.processed).toBe(1)
    expect(sent).toEqual([{ url: 'https://api.example.com/notify', body: JSON.stringify({ customer: 'Siti' }) }])

    const detail = await db.flowkitGetExecution(user.id, execsAfterTick1[0]!.id)
    expect(detail!.status).toBe('succeeded')
    expect(detail!.steps.map(s => `${s.app_key}.${s.action_key}:${s.status}`)).toEqual([
      'webhook.catchRawWebhook:succeeded',
      'datastore.setValue:succeeded',
      'delay.delayFor:waiting',
      'datastore.getValue:succeeded',
      'http.customRequest:succeeded',
    ])
  })
})

describe('Flowkit scheduler trigger', () => {
  it('enqueues schedule_tick on activation, executes on due alarm, and reschedules next tick', async () => {
    const { user } = await bootstrapAdmin('owner')
    const db = database(env)

    const created = await db.flowkitCreateFlow(user.id, { name: 'Heartbeat' })
    if ('error' in created) throw new Error(created.error)
    const flow = created.flow

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'trigger',
      app_key: 'scheduler',
      action_key: 'everyNMinutes',
      parameters: { minutes: 5 },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'datastore',
      action_key: 'setValue',
      parameters: { key: 'last_beat', value: '{{trigger.iso}}' },
    })

    await db.flowkitUpdateFlow(user.id, flow.id, { status: 'active' })

    // Run alarm 6 minutes in the future → executes once and schedules next tick
    const future = Date.now() + 6 * 60_000
    const ran = await db.flowkitRunDueJobs(future)
    expect(ran.processed).toBe(1)

    const execs = await db.flowkitListExecutions(user.id, flow.id)
    expect(execs).toHaveLength(1)
    expect(execs[0]!.status).toBe('succeeded')
    expect(execs[0]!.trigger_source).toBe('scheduler')

    const entries = await db.flowkitListDatastore(user.id)
    expect(entries.find(e => e.key === 'last_beat')?.value).toBeTruthy()
  })
})
