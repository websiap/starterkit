// Linear flow execution engine & chunked Durable Object alarm dispatcher for Flowkit.
// All external network I/O runs OUTSIDE the backup write lock; every SQLite step runs inside `ctx.write(...)`.
import type { RpcContext } from '@/server/plugin'
import { deliverDue, enqueueMail } from '@/features/mail/server'
import { getSetting } from '@/features/settings/read'
import { computeNextScheduleAt } from './apps/core'
import { getOperation } from './apps/registry'
import type { DatastoreAccess } from './apps/types'
import {
  isPlainObject,
  type JsonObject,
  type JsonValue,
  type SyncWebhookResponse,
  type WebhookRequestPayload,
} from './contract'
import { decryptConnectionCredentials, decryptHookSecret, hmacSha256Hex, timingSafeEqual } from './crypto'
import { notifyExecutionUpdate } from './live'
import * as db from './server'
import { buildScope, resolveValue } from './template'

const MAX_JOBS_PER_ALARM = 3
const MAX_SUBREQUESTS_PER_ALARM = 30
const MAX_JOB_RETRIES = 3

type StepMeta = {
  id: number
  position: number
  type: 'trigger' | 'action'
  app_key: string
  action_key: string
  connection_id: number | null
  parameters: Record<string, unknown>
}

export type ExecutionRunResult = {
  executionId: number
  status: 'succeeded' | 'filtered' | 'waiting' | 'failed'
  syncResponse?: SyncWebhookResponse
  lastOutput?: JsonValue
  error?: string | null
}

function makeBudgetedFetch(budget: { remaining: number }): typeof fetch {
  return (input, init) => {
    if (budget.remaining <= 0) {
      throw new Error('Batas subrequest per siklus alarm tercapai.')
    }
    budget.remaining -= 1
    return fetch(input, init)
  }
}

function makeDatastoreAccess(ctx: RpcContext, userId: number): DatastoreAccess {
  return {
    get: (key) => ctx.write(() => db.getDatastoreValue(ctx.sql, userId, key)),
    set: async (key, value) => { await ctx.write(() => db.setDatastoreValue(ctx.sql, userId, key, value as JsonValue)) },
    del: (key) => ctx.write(() => db.deleteDatastoreValue(ctx.sql, userId, key)),
  }
}

function makeAppMailSender(ctx: RpcContext) {
  return async (mail: { to: string; subject: string; text: string; html?: string | null }) => {
    await ctx.write(() => {
      enqueueMail(ctx.sql, { to: mail.to, subject: mail.subject, text: mail.text, html: mail.html ?? null, ref: 'flowkit' })
    })
    const report = await deliverDue({ storage: ctx.storage, env: ctx.env, write: ctx.write })
    return { queued: true, sent: report.sent, failed: report.failed }
  }
}

async function resolveStepCredentials(
  ctx: RpcContext,
  userId: number,
  connectionId: number | null,
): Promise<Record<string, unknown> | null> {
  if (connectionId === null) return null
  const row = await ctx.write(() => db.getConnectionRow(ctx.sql, userId, connectionId))
  if (!row) throw new Error('Koneksi yang dipilih tidak ditemukan.')
  return decryptConnectionCredentials(ctx.env.SETTINGS_KEY, userId, row.app_key, row.credentials_enc)
}

/**
 * Execute a flow linearly starting either from trigger (position 0) or resuming after a delay step.
 * Always calls `ctx.write(...)` as its first operation so backup-lock invariants hold.
 */
export async function runFlowSteps(
  ctx: RpcContext,
  opts: {
    flowId: number
    triggerSource: string
    request?: WebhookRequestPayload
    syncWebhook?: boolean
    precomputedTriggerOutput?: unknown
    resumeExecutionId?: number
    resumeFromStepId?: number
    now?: number
    subrequestBudget?: { remaining: number }
  },
): Promise<ExecutionRunResult | null> {
  const now = opts.now ?? Date.now()
  const budget = opts.subrequestBudget ?? { remaining: 40 }
  const fetchFn = makeBudgetedFetch(budget)

  // Step 1: Load flow, steps, settings, and create or resume execution atomically under the write lock.
  const init = await ctx.write(() => {
    if (typeof opts?.flowId !== 'number') return null
    const loaded = db.getFlowRowInternal(ctx.sql, opts.flowId)
    if (!loaded || loaded.steps.length === 0) return null

    const httpTimeoutMs = getSetting(ctx.sql, 'flowkit.httpTimeoutMs')
    const steps: StepMeta[] = loaded.steps.map(s => ({
      id: s.id,
      position: s.position,
      type: s.type,
      app_key: s.app_key,
      action_key: s.action_key,
      connection_id: s.connection_id,
      parameters: (() => {
        try { return JSON.parse(s.parameters_json) as Record<string, unknown> } catch { return {} }
      })(),
    }))

    let executionId: number
    let priorOutputs: { stepId: number; position: number; output: unknown }[] = []

    if (opts.resumeExecutionId) {
      executionId = opts.resumeExecutionId
      priorOutputs = db.loadExecutionOutputs(ctx.sql, executionId)
      db.finishExecution(ctx.sql, executionId, 'running', null, now)
    } else {
      executionId = db.createExecution(ctx.sql, loaded.flow.id, loaded.flow.user_id, opts.triggerSource, now)
    }

    return {
      userId: loaded.flow.user_id,
      flowId: loaded.flow.id,
      httpTimeoutMs,
      steps,
      executionId,
      priorOutputs,
    }
  })

  if (!init) return null

  const { userId, flowId, httpTimeoutMs, steps, executionId } = init
  const scopeEntries = [...init.priorOutputs]
  const datastore = makeDatastoreAccess(ctx, userId)

  let startIndex = 0
  if (opts.resumeFromStepId !== undefined) {
    const idx = steps.findIndex(s => s.id === opts.resumeFromStepId)
    if (idx === -1) {
      await ctx.write(() => db.finishExecution(ctx.sql, executionId, 'succeeded', null, Date.now()))
      return { executionId, status: 'succeeded' }
    }
    startIndex = idx
  }

  let syncResponse: SyncWebhookResponse | undefined
  let lastOutput: JsonValue = null

  for (let i = startIndex; i < steps.length; i++) {
    const step = steps[i]!
    const startedAt = Date.now()
    const op = getOperation(step.app_key, step.type, step.action_key)
    const scope = buildScope(scopeEntries)
    const resolvedParams = resolveValue(step.parameters, scope)
    const paramsObj = isPlainObject(resolvedParams) ? resolvedParams : {}

    try {
      if (!op) throw new Error(`Operasi ${step.app_key}.${step.action_key} tidak ditemukan.`)
      const credentials = await resolveStepCredentials(ctx, userId, step.connection_id)

      let result
      if (step.type === 'trigger' && opts.precomputedTriggerOutput !== undefined) {
        result = { kind: 'ok' as const, output: opts.precomputedTriggerOutput }
      } else {
        result = await op.run({
          userId,
          flowId,
          stepId: step.id,
          parameters: paramsObj,
          credentials,
          request: step.type === 'trigger' ? opts.request : undefined,
          httpTimeoutMs,
          now,
          fetch: fetchFn,
          datastore,
          sendAppMail: makeAppMailSender(ctx),
        })
      }

      const finishedAt = Date.now()

      if (result.kind === 'filtered') {
        await ctx.write(() => {
          db.recordExecutionStep(ctx.sql, {
            executionId,
            stepId: step.id,
            position: step.position,
            appKey: step.app_key,
            actionKey: step.action_key,
            status: 'filtered',
            input: paramsObj,
            output: result.output,
            error: null,
            startedAt,
            finishedAt,
          })
          db.finishExecution(ctx.sql, executionId, 'filtered', null, finishedAt)
        })
        notifyExecutionUpdate(ctx.state, userId, { executionId, flowId, status: 'filtered' })
        return {
          executionId,
          status: 'filtered',
          ...(opts.syncWebhook ? { syncResponse: { statusCode: 422, headers: {}, body: { ok: false, filtered: true } } } : {}),
        }
      }

      if (result.kind === 'delay') {
        if (opts.syncWebhook) {
          throw new Error('Langkah Delay tidak didukung pada webhook mode sinkron.')
        }
        const nextStep = steps[i + 1]
        await ctx.write(() => {
          db.recordExecutionStep(ctx.sql, {
            executionId,
            stepId: step.id,
            position: step.position,
            appKey: step.app_key,
            actionKey: step.action_key,
            status: 'waiting',
            input: paramsObj,
            output: result.output,
            error: null,
            startedAt,
            finishedAt,
          })
          if (nextStep) {
            db.finishExecution(ctx.sql, executionId, 'waiting', null, finishedAt)
            db.enqueueJob(
              ctx.sql,
              ctx.storage,
              {
                kind: 'resume_flow',
                flowId,
                executionId,
                stepId: nextStep.id,
                runAt: result.resumeAt,
              },
              finishedAt,
            )
          } else {
            db.finishExecution(ctx.sql, executionId, 'succeeded', null, finishedAt)
          }
        })
        const nextStatus = nextStep ? 'waiting' : 'succeeded'
        notifyExecutionUpdate(ctx.state, userId, { executionId, flowId, status: nextStatus })
        return { executionId, status: nextStatus }
      }

      if (result.kind === 'respond') {
        syncResponse = result.response
        lastOutput = (result.response.body ?? null) as JsonValue
        scopeEntries.push({ stepId: step.id, position: step.position, output: result.output })
        await ctx.write(() => {
          db.recordExecutionStep(ctx.sql, {
            executionId,
            stepId: step.id,
            position: step.position,
            appKey: step.app_key,
            actionKey: step.action_key,
            status: 'succeeded',
            input: paramsObj,
            output: result.output,
            error: null,
            startedAt,
            finishedAt,
          })
        })
        if (opts.syncWebhook) {
          await ctx.write(() => db.finishExecution(ctx.sql, executionId, 'succeeded', null, finishedAt))
          notifyExecutionUpdate(ctx.state, userId, { executionId, flowId, status: 'succeeded' })
          return { executionId, status: 'succeeded', syncResponse }
        }
        continue
      }

      // Normal 'ok' result
      lastOutput = (result.output ?? null) as JsonValue
      scopeEntries.push({ stepId: step.id, position: step.position, output: result.output })
      await ctx.write(() => {
        db.recordExecutionStep(ctx.sql, {
          executionId,
          stepId: step.id,
          position: step.position,
          appKey: step.app_key,
          actionKey: step.action_key,
          status: 'succeeded',
          input: paramsObj,
          output: result.output,
          error: null,
          startedAt,
          finishedAt,
        })
      })
    } catch (err) {
      const finishedAt = Date.now()
      const message = err instanceof Error ? err.message : String(err)
      await ctx.write(() => {
        db.recordExecutionStep(ctx.sql, {
          executionId,
          stepId: step.id,
          position: step.position,
          appKey: step.app_key,
          actionKey: step.action_key,
          status: 'failed',
          input: paramsObj,
          output: null,
          error: message,
          startedAt,
          finishedAt,
        })
        db.finishExecution(ctx.sql, executionId, 'failed', message, finishedAt)
      })
      notifyExecutionUpdate(ctx.state, userId, { executionId, flowId, status: 'failed' })
      return {
        executionId,
        status: 'failed',
        error: message,
        ...(opts.syncWebhook ? { syncResponse: { statusCode: 500, headers: {}, body: { ok: false, error: message } } } : {}),
      }
    }
  }

  await ctx.write(() => db.finishExecution(ctx.sql, executionId, 'succeeded', null, Date.now()))
  notifyExecutionUpdate(ctx.state, userId, { executionId, flowId, status: 'succeeded' })
  return {
    executionId,
    status: 'succeeded',
    lastOutput,
    ...(opts.syncWebhook ? { syncResponse: syncResponse ?? { statusCode: 200, headers: {}, body: { ok: true, executionId } } } : {}),
  }
}

/**
 * Handle an incoming webhook request from `ALL /api/hooks/:token`.
 * Takes `ctx.write(...)` as its first operation so backup-lock classification is always satisfied.
 */
export async function handleWebhook(
  ctx: RpcContext,
  hookToken: string,
  request: WebhookRequestPayload,
): Promise<SyncWebhookResponse> {
  const loaded = await ctx.write(() => {
    if (typeof hookToken !== 'string' || !hookToken) return null
    const found = db.getFlowByHookToken(ctx.sql, hookToken)
    if (!found) return null
    const trigger = found.steps.find(s => {
      if (s.type !== 'trigger') return false
      const op = getOperation(s.app_key, 'trigger', s.action_key)
      return op?.triggerMode === 'webhook'
    })
    if (!trigger) return null
    const triggerParams = (() => {
      try { return JSON.parse(trigger.parameters_json) as Record<string, unknown> } catch { return {} }
    })()

    // In draft mode, capture sample payload for the editor's variable picker without executing actions.
    if (found.flow.status === 'draft') {
      const sample = {
        method: request?.method ?? 'POST',
        headers: request?.headers ?? {},
        query: request?.query ?? {},
        body: request?.body ?? {},
      }
      db.saveStepTestOutput(ctx.sql, trigger.id, sample)
      return { kind: 'captured' as const }
    }

    if (found.flow.status !== 'active') {
      return { kind: 'inactive' as const }
    }

    return {
      kind: 'active' as const,
      flowId: found.flow.id,
      userId: found.flow.user_id,
      hookSecretEnc: found.flow.hook_secret_enc,
      triggerId: trigger.id,
      triggerAppKey: trigger.app_key,
      triggerParams,
    }
  })

  if (!loaded) {
    return { statusCode: 404, headers: {}, body: { ok: false, error: 'Webhook not found.' } }
  }
  if (loaded.kind === 'captured') {
    return { statusCode: 202, headers: {}, body: { ok: true, captured: true } }
  }
  if (loaded.kind === 'inactive') {
    return { statusCode: 404, headers: {}, body: { ok: false, error: 'Webhook is not active.' } }
  }

  // Optional secret/HMAC verification outside the write lock
  const defaultVerifyMode = loaded.triggerAppKey === 'telegram' && loaded.hookSecretEnc ? 'header' : 'none'
  const verifyMode = String(loaded.triggerParams.verifyMode ?? defaultVerifyMode)
  if (verifyMode !== 'none' && loaded.hookSecretEnc) {
    const secret = await decryptHookSecret(ctx.env.SETTINGS_KEY, loaded.userId, hookToken, loaded.hookSecretEnc)
    const defaultHeader = loaded.triggerAppKey === 'telegram' ? 'x-telegram-bot-api-secret-token' : 'x-webhook-secret'
    const headerName = String(loaded.triggerParams.verifyHeader ?? defaultHeader).toLowerCase()
    const supplied = request.headers[headerName] ?? ''
    if (verifyMode === 'header') {
      if (!supplied || !timingSafeEqual(supplied, secret)) {
        return { statusCode: 401, headers: {}, body: { ok: false, error: 'Invalid webhook secret.' } }
      }
    } else if (verifyMode === 'hmac-sha256') {
      const expected = await hmacSha256Hex(secret, request.rawBody ?? '')
      const cleanSupplied = supplied.replace(/^sha256=/i, '').toLowerCase()
      if (!cleanSupplied || !timingSafeEqual(cleanSupplied, expected)) {
        return { statusCode: 401, headers: {}, body: { ok: false, error: 'Invalid webhook signature.' } }
      }
    }
  }

  const workSynchronously = loaded.triggerParams.workSynchronously === true
  if (workSynchronously) {
    const result = await runFlowSteps(ctx, {
      flowId: loaded.flowId,
      triggerSource: 'webhook_sync',
      request,
      syncWebhook: true,
    })
    return result?.syncResponse ?? { statusCode: 200, headers: {}, body: { ok: true } }
  }

  // Async default: enqueue webhook_run job and return 202 immediately
  await ctx.write(() => {
    db.enqueueJob(ctx.sql, ctx.storage, {
      kind: 'webhook_run',
      flowId: loaded.flowId,
      stepId: loaded.triggerId,
      payload: request,
      runAt: Date.now(),
    })
  })
  return { statusCode: 202, headers: {}, body: { ok: true, queued: true } }
}

/**
 * Test a single step in the editor using prior steps' `last_test_json` as variable scope,
 * saving the resulting output to `step.last_test_json`.
 */
export async function testSingleStep(
  ctx: RpcContext,
  userId: number,
  flowId: number,
  stepId: number,
  sampleRequest?: WebhookRequestPayload,
): Promise<{ ok: true; output: JsonValue; kind: string } | { ok: false; error: string; status: number }> {
  const loaded = await ctx.write(() => {
    if (typeof userId !== 'number' || typeof flowId !== 'number' || typeof stepId !== 'number') return null
    const detail = db.getFlowDetail(ctx.sql, userId, flowId)
    if (!detail) return null
    const target = detail.steps.find(s => s.id === stepId)
    if (!target) return null
    const httpTimeoutMs = getSetting(ctx.sql, 'flowkit.httpTimeoutMs')
    return { detail, target, httpTimeoutMs }
  })

  if (!loaded) return { ok: false, error: 'Langkah tidak ditemukan.', status: 404 }

  const { detail, target, httpTimeoutMs } = loaded
  const op = getOperation(target.app_key, target.type, target.action_key)
  if (!op) return { ok: false, error: 'Operasi tidak ditemukan.', status: 400 }

  const priorEntries = detail.steps
    .filter(s => s.position < target.position && s.last_test !== null)
    .map(s => ({ stepId: s.id, position: s.position, output: s.last_test }))
  const scope = buildScope(priorEntries)
  const resolved = resolveValue(target.parameters, scope)
  const paramsObj = isPlainObject(resolved) ? resolved : {}

  try {
    const credentials = await resolveStepCredentials(ctx, userId, target.connection_id)
    const result = await op.run({
      userId,
      flowId,
      stepId: target.id,
      parameters: paramsObj,
      credentials,
      request: sampleRequest,
      httpTimeoutMs,
      now: Date.now(),
      fetch,
      datastore: makeDatastoreAccess(ctx, userId),
      sendAppMail: makeAppMailSender(ctx),
    })
    await ctx.write(() => db.saveStepTestOutput(ctx.sql, target.id, result.output))
    return { ok: true, output: (result.output ?? null) as JsonValue, kind: result.kind }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), status: 400 }
  }
}

/**
 * Chunked Durable Object `alarm()` dispatcher.
 * Processes up to MAX_JOBS_PER_ALARM due jobs per invocation (sharing MAX_SUBREQUESTS_PER_ALARM)
 * and re-schedules the next alarm.
 */
export async function runAlarm(ctx: RpcContext, now = Date.now()): Promise<{ processed: number }> {
  const claimed = await ctx.write(() => db.claimDueJobs(ctx.sql, now, MAX_JOBS_PER_ALARM))
  const budget = { remaining: MAX_SUBREQUESTS_PER_ALARM }
  let processed = 0

  for (const job of claimed) {
    try {
      if (job.kind === 'webhook_run' && job.flow_id !== null) {
        const req = job.payload_json ? (JSON.parse(job.payload_json) as WebhookRequestPayload) : undefined
        await runFlowSteps(ctx, {
          flowId: job.flow_id,
          triggerSource: 'webhook_async',
          request: req,
          now,
          subrequestBudget: budget,
        })
      } else if (job.kind === 'resume_flow' && job.flow_id !== null && job.execution_id !== null) {
        await runFlowSteps(ctx, {
          flowId: job.flow_id,
          triggerSource: 'delay_resume',
          resumeExecutionId: job.execution_id,
          resumeFromStepId: job.step_id ?? undefined,
          now,
          subrequestBudget: budget,
        })
      } else if (job.kind === 'schedule_tick' && job.flow_id !== null) {
        // Re-enqueue the next schedule occurrence BEFORE running actions so a slow/failing run never stops future ticks
        const shouldRun = await ctx.write(() => {
          const loaded = db.getFlowRowInternal(ctx.sql, job.flow_id!)
          if (!loaded || loaded.flow.status !== 'active') return false
          const trigger = loaded.steps.find(s => s.type === 'trigger' && s.app_key === 'scheduler')
          if (!trigger) return false
          const params = (() => {
            try { return JSON.parse(trigger.parameters_json) as Record<string, unknown> } catch { return {} }
          })()
          const minMinutes = getSetting(ctx.sql, 'flowkit.minScheduleMinutes')
          const nextRun = computeNextScheduleAt(trigger.action_key, params, now, minMinutes)
          db.enqueueJob(ctx.sql, ctx.storage, { kind: 'schedule_tick', flowId: job.flow_id, stepId: trigger.id, runAt: nextRun }, now)
          return true
        })
        if (shouldRun) {
          await runFlowSteps(ctx, {
            flowId: job.flow_id,
            triggerSource: 'scheduler',
            now,
            subrequestBudget: budget,
          })
        }
      } else if (job.kind === 'poll_tick' && job.flow_id !== null) {
        const pollMeta = await ctx.write(() => {
          const loaded = db.getFlowRowInternal(ctx.sql, job.flow_id!)
          if (!loaded || loaded.flow.status !== 'active') return null
          const trigger = loaded.steps.find(s => s.type === 'trigger')
          if (!trigger) return null
          const op = getOperation(trigger.app_key, 'trigger', trigger.action_key)
          if (!op || op.triggerMode !== 'poll' || !op.poll) return null
          const params = (() => {
            try { return JSON.parse(trigger.parameters_json) as Record<string, unknown> } catch { return {} }
          })()
          const minMinutes = getSetting(ctx.sql, 'flowkit.minScheduleMinutes')
          const requested = Number(params.intervalMinutes ?? minMinutes)
          const minutes = Math.max(minMinutes, Math.min(1440, Number.isFinite(requested) ? Math.floor(requested) : minMinutes))
          db.enqueueJob(ctx.sql, ctx.storage, { kind: 'poll_tick', flowId: job.flow_id, stepId: trigger.id, runAt: now + minutes * 60_000 }, now)
          const httpTimeoutMs = getSetting(ctx.sql, 'flowkit.httpTimeoutMs')
          return {
            userId: loaded.flow.user_id,
            flowId: loaded.flow.id,
            trigger,
            params,
            httpTimeoutMs,
          }
        })
        if (pollMeta) {
          const op = getOperation(pollMeta.trigger.app_key, 'trigger', pollMeta.trigger.action_key)!
          const credentials = await resolveStepCredentials(ctx, pollMeta.userId, pollMeta.trigger.connection_id)
          const items = await op.poll!({
            userId: pollMeta.userId,
            flowId: pollMeta.flowId,
            stepId: pollMeta.trigger.id,
            parameters: pollMeta.params,
            credentials,
            httpTimeoutMs: pollMeta.httpTimeoutMs,
            now,
            fetch: makeBudgetedFetch(budget),
            datastore: makeDatastoreAccess(ctx, pollMeta.userId),
            sendAppMail: makeAppMailSender(ctx),
          })
          const unseenKeys = await ctx.write(() =>
            db.filterAndRecordPollSeen(ctx.sql, pollMeta.trigger.id, items.map(it => it.itemKey), now),
          )
          const unseenSet = new Set(unseenKeys)
          const freshItems = items.filter(it => unseenSet.has(it.itemKey)).slice(0, 5)
          for (const item of freshItems) {
            if (budget.remaining <= 0) break
            await runFlowSteps(ctx, {
              flowId: pollMeta.flowId,
              triggerSource: 'poll',
              precomputedTriggerOutput: item.data,
              now,
              subrequestBudget: budget,
            })
          }
        }
      } else if (job.kind === 'prune_executions') {
        await ctx.write(() => {
          db.pruneOldData(ctx.sql, now)
          db.enqueueJob(ctx.sql, ctx.storage, { kind: 'prune_executions', runAt: now + 86_400_000 }, now)
        })
      }

      await ctx.write(() => db.completeJob(ctx.sql, job.id))
      processed += 1
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      const retryAt = job.attempts < MAX_JOB_RETRIES ? Date.now() + 30_000 * 2 ** (job.attempts - 1) : null
      await ctx.write(() => db.failJob(ctx.sql, job.id, message, retryAt))
    }
  }

  // Schedule next alarm tick: immediate chunk (200 ms) if more due jobs remain, else earliest future job
  await ctx.write(() => {
    const checkNow = Date.now()
    if (db.hasMoreDueJobs(ctx.sql, checkNow)) {
      void ctx.storage.setAlarm(checkNow + 200)
    } else {
      db.syncAlarm(ctx.storage, ctx.sql)
    }
  })

  return { processed }
}

/** Handle a public form submission from `POST /f/:token`. */
export async function handleFormSubmit(
  ctx: RpcContext,
  hookToken: string,
  submittedFields: JsonObject,
): Promise<{ ok: boolean; executionId?: number; status?: string }> {
  const form = await ctx.write(() => {
    if (typeof hookToken !== 'string' || !hookToken) return null
    return db.getPublicForm(ctx.sql, hookToken)
  })
  if (!form) return { ok: false }
  const result = await runFlowSteps(ctx, {
    flowId: form.flowId,
    triggerSource: 'public_form',
    request: {
      method: 'POST',
      headers: {},
      query: {},
      body: submittedFields as unknown as JsonValue,
      rawBody: JSON.stringify(submittedFields),
    },
  })
  return { ok: true, executionId: result?.executionId, status: result?.status }
}

/** Trigger one of the signed-in user's flows directly (used by MCP `flowkit.triggerFlow`). */
export async function triggerFlowManually(
  ctx: RpcContext,
  userId: number,
  flowId: number,
  payload: JsonObject,
): Promise<ExecutionRunResult | null> {
  const owned = await ctx.write(() => {
    if (typeof userId !== 'number' || typeof flowId !== 'number') return false
    const detail = db.getFlowDetail(ctx.sql, userId, flowId)
    return Boolean(detail && detail.steps.some(s => s.type === 'trigger'))
  })
  if (!owned) return null
  return runFlowSteps(ctx, {
    flowId,
    triggerSource: 'mcp',
    request: {
      method: 'POST',
      headers: {},
      query: {},
      body: payload as unknown as JsonValue,
      rawBody: JSON.stringify(payload),
    },
  })
}
