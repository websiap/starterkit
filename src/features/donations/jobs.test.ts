import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { LOCK_LIMITS, WriteLock } from '@/server/lock'
import { contextOf, type RpcContext } from '@/server/plugin'
import { JOB_LIMITS, backoff, cancelJob, claimJobs, enqueueJob, fenceOf, finishJob, runJobs, setDispatchPaused, type JobKind, type JobLimits, type JobResult } from './jobs'

// Each test gets its own object (the alarm is per object) with the plugin's migrations applied.
let next = 0
type Ctx = RpcContext & { lock: WriteLock }
const inObject = <R>(callback: (ctx: Ctx) => Promise<R> | R, effects = false) =>
  runInDurableObject(env.DB.get(env.DB.idFromName(`jobs-${next++}`)), (_, state) => {
    const lock = new WriteLock({ ...LOCK_LIMITS, writeWaitMs: 30 })
    const ctx = contextOf(state, { ...env, DONATIONS_EFFECTS_ENABLED: effects ? 'true' : 'false' }, lock)
    return callback({ ...ctx, lock })
  })

const kind = (name: string, effect: JobKind['effect'], run: JobKind['run'] = async () => ({ done: true }), extra: Partial<JobKind> = {}): JobKind => ({ name, effect, run, ...extra })
const fence = (ctx: RpcContext) => fenceOf(ctx.sql, ctx.env)
// Jobs are due in the future, and runJobs runs on a clock an hour ahead: the object's real alarm (whose kinds do not
// include these test kinds) never fires during a test.
const minutes = (n: number) => Date.now() + n * 60_000
const clock = () => minutes(60)
const enqueue = (ctx: RpcContext, job: JobKind, key: string, dueAt = minutes(30)) => enqueueJob(ctx.storage, fence(ctx), job, { key, dueAt })
const run = (ctx: RpcContext, kinds: JobKind[], limits: JobLimits = fast) => runJobs(ctx, kinds, limits, clock)
const row = (ctx: RpcContext, key: string) => ctx.sql.exec<{ state: string; attempts: number; due_at: number; last_error: string | null; provider_ref: string | null; lease_token: string | null }>(
  'SELECT state, attempts, due_at, last_error, provider_ref, lease_token FROM donations_jobs WHERE dedupe_key = ?', key).one()
const fast: JobLimits = { ...JOB_LIMITS, timeoutMs: 50 }

describe('enqueueing', () => {
  it('keeps one job per key', () => inObject(ctx => {
    const job = kind('test.noop', 'internal')
    const due = minutes(5)
    const first = enqueue(ctx, job, 'a', due)
    const again = enqueue(ctx, job, 'a', minutes(1))
    expect(first.created).toBe(true)
    expect(again).toEqual({ id: first.id, created: false })
    expect(row(ctx, 'a').due_at).toBe(due)
    expect(ctx.sql.exec('SELECT count(*) AS n FROM donations_jobs').one().n).toBe(1)
  }))

  it('keeps the alarm at the earliest pending job, whatever the order', () => inObject(async ctx => {
    const job = kind('test.noop', 'internal')
    const [late, early, middle] = [minutes(60), minutes(1), minutes(30)]
    enqueue(ctx, job, 'late', late)
    enqueue(ctx, job, 'early', early)
    enqueue(ctx, job, 'middle', middle)
    expect(await ctx.storage.getAlarm()).toBe(early)
    cancelJob(ctx.storage, fence(ctx), 'early')
    expect(await ctx.storage.getAlarm()).toBe(middle)
    cancelJob(ctx.storage, fence(ctx), 'middle')
    cancelJob(ctx.storage, fence(ctx), 'late')
    expect(await ctx.storage.getAlarm()).toBeNull()
  }))

  it('rolls back with the domain write that made it', () => inObject(async ctx => {
    const before = minutes(60)
    enqueue(ctx, kind('test.noop', 'internal'), 'kept', before)
    expect(() => ctx.storage.transactionSync(() => {
      enqueue(ctx, kind('test.noop', 'internal'), 'dropped', minutes(1))
      throw new Error('domain rule broken')
    })).toThrow('domain rule broken')
    expect(ctx.sql.exec("SELECT count(*) AS n FROM donations_jobs WHERE dedupe_key = 'dropped'").one().n).toBe(0)
    expect(await ctx.storage.getAlarm()).toBe(before)
  }))
})

describe('running', () => {
  it('records success and clears the alarm when nothing is left', () => inObject(async ctx => {
    const job = kind('test.ok', 'internal', async () => ({ done: true, ref: 'ref-1' }))
    enqueue(ctx, job, 'ok')
    await run(ctx, [job])
    expect(row(ctx, 'ok')).toMatchObject({ state: 'succeeded', attempts: 1, provider_ref: 'ref-1', lease_token: null })
    expect(await ctx.storage.getAlarm()).toBeNull()
  }))

  it('retries with backoff, then fails after maxAttempts', () => inObject(async ctx => {
    const job = kind('test.flaky', 'internal', async () => ({ retry: 'Sementara gagal.' }), { maxAttempts: 2 })
    enqueue(ctx, job, 'flaky')
    const before = clock()
    await run(ctx, [job])
    const waiting = row(ctx, 'flaky')
    expect(waiting).toMatchObject({ state: 'pending', attempts: 1, last_error: 'Sementara gagal.' })
    expect(waiting.due_at).toBeGreaterThanOrEqual(before + JOB_LIMITS.backoffBaseMs * 0.8)
    expect(waiting.due_at).toBeLessThanOrEqual(clock() + JOB_LIMITS.backoffBaseMs * 1.2)
    expect(await ctx.storage.getAlarm()).toBe(waiting.due_at)
    ctx.sql.exec("UPDATE donations_jobs SET due_at = ? WHERE dedupe_key = 'flaky'", minutes(30))
    await run(ctx, [job])
    expect(row(ctx, 'flaky')).toMatchObject({ state: 'failed', attempts: 2 })
  }))

  it('grows the backoff to its ceiling', () => {
    const mid = () => 0.5
    expect([1, 2, 3].map(n => backoff(n, JOB_LIMITS, mid))).toEqual([30_000, 60_000, 120_000])
    expect(backoff(20, JOB_LIMITS, mid)).toBe(JOB_LIMITS.backoffMaxMs)
    expect(backoff(1, JOB_LIMITS, () => 0)).toBe(24_000)
    expect(backoff(1, JOB_LIMITS, () => 0.999999)).toBe(36_000)
  })

  it('a throw retries repeatable work and leaves external work unknown', () => inObject(async ctx => {
    const boom = async (): Promise<JobResult> => { throw new Error('network down') }
    const cleanup = kind('test.cleanup', 'internal', boom)
    const send = kind('test.send', 'external', boom)
    enqueue(ctx, cleanup, 'cleanup')
    enqueue(ctx, send, 'send')
    await run(ctx, [cleanup, send])
    expect(row(ctx, 'cleanup')).toMatchObject({ state: 'pending', last_error: 'Gagal dijalankan.' })
    expect(row(ctx, 'send')).toMatchObject({ state: 'unknown', last_error: 'Gagal dijalankan.' })
  }, true))

  it('a timeout aborts the run and is treated like a throw', () => inObject(async ctx => {
    let aborted = false
    const hang = kind('test.hang', 'external', (_, { signal }) => new Promise(() => { signal.addEventListener('abort', () => { aborted = true }) }))
    enqueue(ctx, hang, 'hang')
    await run(ctx, [hang])
    expect(aborted).toBe(true)
    expect(row(ctx, 'hang')).toMatchObject({ state: 'unknown', last_error: 'Waktu habis sebelum ada jawaban.' })
  }, true))

  it('fails a job whose kind no longer exists', () => inObject(async ctx => {
    enqueue(ctx, kind('test.gone', 'internal'), 'gone')
    await run(ctx, [])
    expect(row(ctx, 'gone')).toMatchObject({ state: 'failed', last_error: 'Jenis tugas tidak dikenal: test.gone.' })
  }))

  it('runs at most `concurrency` jobs at once', () => inObject(async ctx => {
    let running = 0
    let peak = 0
    const slow = kind('test.slow', 'internal', async () => { peak = Math.max(peak, ++running); await new Promise(resolve => setTimeout(resolve, 5)); running--; return { done: true } })
    for (const key of ['1', '2', '3', '4', '5']) enqueue(ctx, slow, key)
    await run(ctx, [slow])
    expect(peak).toBe(JOB_LIMITS.concurrency)
    expect(ctx.sql.exec("SELECT count(*) AS n FROM donations_jobs WHERE state = 'succeeded'").one().n).toBe(5)
  }))

  it('starts nothing after the window and puts the rest back without counting an attempt', () => inObject(async ctx => {
    let runs = 0
    const job = kind('test.late', 'internal', async () => { runs++; return { done: true } })
    enqueue(ctx, job, 'late')
    await run(ctx, [job], { ...fast, windowMs: 0 })
    expect(runs).toBe(0)
    expect(row(ctx, 'late')).toMatchObject({ state: 'pending', attempts: 0, lease_token: null })
    expect(await ctx.storage.getAlarm()).toBe(row(ctx, 'late').due_at)
  }))
})

describe('fair batches', () => {
  it('takes kinds in turn and says when more is due', () => inObject(ctx => {
    const bulk = kind('test.bulk', 'internal')
    const payment = kind('test.payment', 'internal')
    const at = minutes(30)
    for (let i = 0; i < 5; i++) enqueue(ctx, bulk, `bulk-${i}`, at + i)
    enqueue(ctx, payment, 'payment-0', at + 10)
    enqueue(ctx, payment, 'payment-1', at + 11)
    const { jobs, more } = claimJobs(ctx.storage, fence(ctx), { ...JOB_LIMITS, batch: 4 }, clock())
    expect(jobs.map(job => job.kind)).toEqual(['test.bulk', 'test.payment', 'test.bulk', 'test.payment'])
    expect(more).toBe(true)
  }))
})

describe('the dispatch fence', () => {
  const external = kind('test.external', 'external')
  const destructive = kind('test.destructive', 'destructive')
  const internal = kind('test.internal', 'internal')
  const all = [external, destructive, internal]
  const states = (ctx: RpcContext) => ['external', 'destructive', 'internal'].map(key => row(ctx, key).state)

  it('holds external work while the environment flag is off, without waking for it', () => inObject(async ctx => {
    enqueue(ctx, external, 'external')
    expect(await ctx.storage.getAlarm()).toBeNull()
    for (const job of [destructive, internal]) enqueue(ctx, job, job.name.slice(5))
    await run(ctx, all)
    expect(states(ctx)).toEqual(['pending', 'succeeded', 'succeeded'])
    expect(await ctx.storage.getAlarm()).toBeNull()
  }))

  it('holds external and destructive work while paused, and resuming wakes for it', () => inObject(async ctx => {
    setDispatchPaused(ctx.storage, ctx.env, true, null)
    for (const job of all) enqueue(ctx, job, job.name.slice(5))
    await run(ctx, all)
    expect(states(ctx)).toEqual(['pending', 'pending', 'succeeded'])
    expect(await ctx.storage.getAlarm()).toBeNull()
    setDispatchPaused(ctx.storage, ctx.env, false, null)
    expect(await ctx.storage.getAlarm()).toBe(row(ctx, 'external').due_at)
    await run(ctx, all)
    expect(states(ctx)).toEqual(['succeeded', 'succeeded', 'succeeded'])
  }, true))
})

describe('leases', () => {
  it('wakes at the lease end; a lost lease puts repeatable work back and leaves the rest unknown', () => inObject(async ctx => {
    const check = kind('test.check', 'external', undefined, { repeatable: true })
    const send = kind('test.send', 'external')
    enqueue(ctx, check, 'check')
    enqueue(ctx, send, 'send')
    const now = clock()
    const { jobs } = claimJobs(ctx.storage, fence(ctx), JOB_LIMITS, now)
    expect(await ctx.storage.getAlarm()).toBe(now + JOB_LIMITS.leaseMs)
    // The object restarted mid-run: nobody finishes the batch. At the lease end both are recovered.
    const later = now + JOB_LIMITS.leaseMs
    const recovered = claimJobs(ctx.storage, fence(ctx), JOB_LIMITS, later)
    expect(recovered.jobs.map(job => job.kind)).toEqual(['test.check'])
    expect(row(ctx, 'check')).toMatchObject({ state: 'leased', attempts: 2 })
    expect(row(ctx, 'send')).toMatchObject({ state: 'unknown', last_error: 'Hasilnya tidak tercatat sebelum batas waktu. Periksa sebelum mengulang.' })
    // The first run reports late: its token no longer holds the lease, so its result is dropped.
    const old = jobs.find(job => job.kind === 'test.check')!
    expect(finishJob(ctx.storage, fence(ctx), old.id, old.token, { done: true }, JOB_LIMITS, later)).toBe(false)
    expect(row(ctx, 'check').state).toBe('leased')
    const current = recovered.jobs[0]
    expect(finishJob(ctx.storage, fence(ctx), current.id, current.token, { done: true }, JOB_LIMITS, later)).toBe(true)
    expect(row(ctx, 'check').state).toBe('succeeded')
  }, true))

  it('fails repeatable work that keeps losing its lease', () => inObject(ctx => {
    const job = kind('test.crash', 'internal', undefined, { maxAttempts: 1 })
    enqueue(ctx, job, 'crash')
    const now = clock()
    claimJobs(ctx.storage, fence(ctx), JOB_LIMITS, now)
    claimJobs(ctx.storage, fence(ctx), JOB_LIMITS, now + JOB_LIMITS.leaseMs)
    expect(row(ctx, 'crash')).toMatchObject({ state: 'failed', attempts: 1, last_error: 'Terhenti berulang kali sebelum selesai.' })
  }))
})

describe('a backup holding the lock', () => {
  it('at wake-up: nothing is claimed and the alarm moves busyRetryMs later', () => inObject(async ctx => {
    const job = kind('test.noop', 'internal')
    enqueue(ctx, job, 'waiting')
    const held = await ctx.lock.acquire()
    expect('release' in held).toBe(true)
    const before = clock()
    await run(ctx, [job])
    expect(row(ctx, 'waiting')).toMatchObject({ state: 'pending', attempts: 0 })
    expect(await ctx.storage.getAlarm()).toBeGreaterThanOrEqual(before + JOB_LIMITS.busyRetryMs)
    if ('release' in held) held.release()
    await run(ctx, [job])
    expect(row(ctx, 'waiting').state).toBe('succeeded')
  }))

  it('while recording a result: the result waits for the lease end', () => inObject(async ctx => {
    let held: Awaited<ReturnType<WriteLock['acquire']>> | undefined
    const job = kind('test.during', 'internal', async () => { held = await ctx.lock.acquire(); return { done: true } })
    enqueue(ctx, job, 'during')
    await run(ctx, [job])
    expect(row(ctx, 'during')).toMatchObject({ state: 'leased', attempts: 1 })
    if (held && 'release' in held) held.release()
  }))
})

describe('the plugin alarm', () => {
  it('runs the job core through the Durable Object', async () => {
    const stub = env.DB.get(env.DB.idFromName('jobs-alarm'))
    await runInDurableObject(stub, (_, state) => {
      enqueueJob(state.storage, fenceOf(state.storage.sql, env), kind('test.unregistered', 'internal'), { key: 'via-alarm' })
    })
    // Due now: the runtime may fire the alarm before this line does; either way the Db's alarm ran the job core.
    await runDurableObjectAlarm(stub)
    const result = await runInDurableObject(stub, async (_, state) => [
      state.storage.sql.exec<{ state: string }>("SELECT state FROM donations_jobs WHERE dedupe_key = 'via-alarm'").one().state,
      await state.storage.getAlarm(),
    ])
    expect(result).toEqual(['failed', null])
  })
})
