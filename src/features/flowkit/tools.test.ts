import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import { database } from '@/server/db'
import { callTool, tools, type ToolCaller } from '@/server/tools'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

async function callerOf(cookie: string, scopes: ('mcp:read' | 'mcp:write')[] = ['mcp:read', 'mcp:write']): Promise<ToolCaller> {
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser }>()
  return { user, grantId: 1, scopes }
}

describe('Flowkit MCP tools (AI-native flow management)', () => {
  it('lets an AI discover apps/connections, create/edit/test/trigger flows, inspect executions, and delete flows', async () => {
    const { cookie: ownerCookie, user: owner } = await bootstrapAdmin('owner')
    const memberCookie = await accountSession(ownerCookie, 'budi')
    const db = database(env)

    await db.flowkitCreateConnection(owner.id, {
      app_key: 'telegram',
      name: 'Bot AI',
      credentials: { botToken: '999:SUPER_SECRET_BOT' },
    })

    const ai = await callerOf(ownerCookie)
    const readOnlyAi = await callerOf(ownerCookie, ['mcp:read'])
    const otherAi = await callerOf(memberCookie)

    // 1. Discover apps & connections (secrets never leaked)
    const appsAll = await callTool(tools, db, ai, 'flowkit.listApps', {})
    expect(appsAll.ok).toBe(true)
    if (appsAll.ok) expect((appsAll.data as { apps: unknown[] }).apps.length).toBe(17)

    const appsOne = await callTool(tools, db, ai, 'flowkit.listApps', { appKey: 'expression' })
    expect(appsOne.ok).toBe(true)
    if (appsOne.ok) expect((appsOne.data as { apps: { key: string }[] }).apps.map(a => a.key)).toEqual(['expression'])

    const conns = await callTool(tools, db, ai, 'flowkit.listConnections', { appKey: 'telegram' })
    expect(conns.ok).toBe(true)
    expect(JSON.stringify(conns)).not.toContain('999:SUPER_SECRET_BOT')

    // 2. Read-only token cannot create a flow
    const denied = await callTool(tools, db, readOnlyAi, 'flowkit.createFlow', { name: 'Blocked' })
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.code).toBe('insufficient_scope')

    // 3. Create & activate a complete 3-step flow in ONE call
    const created = await callTool(tools, db, ai, 'flowkit.createFlow', {
      name: 'AI Diskon Otomatis',
      activate: true,
      steps: [
        { type: 'trigger', app_key: 'webhook', action_key: 'catchRawWebhook', parameters: { workSynchronously: true } },
        {
          type: 'action',
          app_key: 'expression',
          action_key: 'evaluate',
          name: 'Hitung Harga',
          parameters: { inputs: { amount: '{{trigger.body.amount}}' }, expression: 'round(amount * 0.9)' },
        },
        {
          type: 'action',
          app_key: 'webhook',
          action_key: 'respondWith',
          parameters: { statusCode: 200, body: { ok: true, total: '{{step1.result}}' } },
        },
      ],
    })
    expect(created.ok).toBe(true)
    if (!created.ok) throw new Error(created.message)
    const flow = (created.data as { flow: { id: number; status: string; steps: { id: number }[] } }).flow
    expect(flow.status).toBe('active')
    expect(flow.steps).toHaveLength(3)

    // 4. Test trigger & expression step individually
    const t0 = await callTool(tools, db, ai, 'flowkit.testStep', {
      flowId: flow.id,
      stepId: flow.steps[0]!.id,
      sampleBody: { amount: 100000 },
    })
    expect(t0.ok).toBe(true)

    const t1 = await callTool(tools, db, ai, 'flowkit.testStep', {
      flowId: flow.id,
      stepId: flow.steps[1]!.id,
    })
    expect(t1.ok).toBe(true)
    if (t1.ok) expect((t1.data as { output: { result: number } }).output.result).toBe(90000)

    // 5. Update step expression (change discount to 20%) and trigger flow directly -> returns final output!
    const updStep = await callTool(tools, db, ai, 'flowkit.updateStep', {
      flowId: flow.id,
      stepId: flow.steps[1]!.id,
      parameters: { inputs: { amount: '{{trigger.body.amount}}' }, expression: 'round(amount * 0.8)' },
    })
    expect(updStep.ok).toBe(true)

    const triggered = await callTool(tools, db, ai, 'flowkit.triggerFlow', {
      flowId: flow.id,
      payload: { amount: 100000 },
    })
    expect(triggered.ok).toBe(true)
    if (!triggered.ok) throw new Error(triggered.message)
    const runData = triggered.data as { executionId: number; status: string; output: { ok: boolean; total: number } }
    expect(runData.status).toBe('succeeded')
    expect(runData.output).toEqual({ ok: true, total: 80000 })

    // 6. Inspect full execution detail (for AI debugging)
    const execDetail = await callTool(tools, db, ai, 'flowkit.getExecution', { executionId: runData.executionId })
    expect(execDetail.ok).toBe(true)
    if (execDetail.ok) {
      expect((execDetail.data as { execution: { steps: unknown[] } }).execution.steps).toHaveLength(3)
    }

    // 7. Add & delete a step, update flow status, verify ownership isolation
    const added = await callTool(tools, db, ai, 'flowkit.addStep', {
      flowId: flow.id,
      step: { type: 'action', app_key: 'formatter', action_key: 'text', parameters: { transform: 'trim', input: ' hi ' } },
    })
    expect(added.ok).toBe(true)
    if (added.ok) {
      const addedId = (added.data as { step: { id: number } }).step.id
      const delStep = await callTool(tools, db, ai, 'flowkit.deleteStep', { flowId: flow.id, stepId: addedId })
      expect(delStep.ok).toBe(true)
    }

    const paused = await callTool(tools, db, ai, 'flowkit.updateFlow', { flowId: flow.id, status: 'paused' })
    expect(paused.ok).toBe(true)
    if (paused.ok) expect((paused.data as { flow: { status: string } }).flow.status).toBe('paused')

    // Other user cannot get, update, inspect execution, or delete owner's flow
    expect((await callTool(tools, db, otherAi, 'flowkit.getFlow', { flowId: flow.id })).ok).toBe(false)
    expect((await callTool(tools, db, otherAi, 'flowkit.getExecution', { executionId: runData.executionId })).ok).toBe(false)
    expect((await callTool(tools, db, otherAi, 'flowkit.deleteFlow', { flowId: flow.id })).ok).toBe(false)

    // Owner deletes flow cleanly
    const deleted = await callTool(tools, db, ai, 'flowkit.deleteFlow', { flowId: flow.id })
    expect(deleted.ok).toBe(true)
  })
})
