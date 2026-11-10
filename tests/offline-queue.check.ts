import type { AuthUser } from '../src/features/auth/contract'
import { createOfflineStore, type OfflineStore } from '../src/features/expenses/offline'

/**
 * Native browser proof (not a Vitest test). With the Vite dev server running,
 * execute in its page's DevTools console:
 *   await (await import('/tests/offline-queue.check.ts')).runOfflineQueueChecks()
 * DevTools cannot use a static import declaration; that console-only command
 * loads this proof. All authored module dependencies below use static imports.
 * Uses only unique test databases; never opens or clears the application's DB.
 * The injected transport models server responses, not the server implementation.
 */
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const user = (id: number): AuthUser => ({
  id, username: `offline-check-${id}`, role: 'member', active: true,
  must_change_password: false, created_at: '2026-01-01T00:00:00.000Z',
})
const account = user(101)
type Input = { note: string }
const httpError = (status: number, code: string) => Object.assign(new Error(code), {
  status, data: { code, error: code },
})

async function isolated(check: (get: () => OfflineStore, reopen: () => Promise<void>) => Promise<void>) {
  const name = `catatbareng-offline-check-${crypto.randomUUID()}`
  let store = createOfflineStore(name)
  try {
    await check(() => store, async () => {
      await store.close()
      store = createOfflineStore(name)
    })
  } finally {
    await store.close()
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error(`Test database cleanup blocked: ${name}`))
    await promise
  }
}

async function persistenceAndIdempotentRetry() {
  await isolated(async (get, reopen) => {
    await get().retainOfflineIdentity(account)
    await get().saveOfflineSnapshot(account.id, { marker: 'saved snapshot' })
    await get().enqueueOfflineCreate<Input>(account.id, { note: 'persist me' })
    const before = await get().readOfflineState<{ marker: string }, Input>(account.id)
    assert(before?.pending.length === 1, 'Enqueue must persist one operation')
    const operationId = before.pending[0].operationId
    await reopen()
    const restored = await get().readOfflineState<{ marker: string }, Input>(account.id)
    assert(restored?.snapshot?.marker === 'saved snapshot', 'Snapshot must survive closing/reopening IDB')
    assert(restored.pending[0]?.operationId === operationId, 'Operation identity must survive reopening IDB')
    assert(restored.pending[0]?.input.note === 'persist me', 'Operation body must survive reopening IDB')

    // Commit once, then lose the response. The retry must reuse the exact key/body.
    const committed = new Map<string, string>()
    const attempts: string[] = []
    let dropResponse = true
    const submit = async (body: Input & { operationId: string; accountId: number }) => {
      assert(body.accountId === account.id, 'Transport must receive the owning account')
      const serialized = JSON.stringify(body)
      const previous = committed.get(body.operationId)
      assert(previous === undefined || previous === serialized, 'Retry must preserve the entire request body')
      committed.set(body.operationId, serialized)
      attempts.push(body.operationId)
      if (dropResponse) {
        dropResponse = false
        throw new TypeError('Response lost after commit')
      }
      return { expenseId: 1, replayed: previous !== undefined }
    }
    const uncertain = await get().replayOfflineCreates<Input>(account, submit)
    assert(uncertain.blocked === 'network', 'Lost response must stop replay as a network failure')
    await reopen()
    const retained = await get().readOfflineState<unknown, Input>(account.id)
    assert(retained?.pending[0]?.operationId === operationId, 'Uncertain operation must survive reload')
    assert(retained.pending[0].mayHaveReachedServer, 'Uncertain operation must retain its delivery uncertainty')
    await get().replayOfflineCreates<Input>(account, submit)
    assert(attempts.length === 2 && attempts.every(id => id === operationId), 'Retry must reuse the persisted operation ID')
    assert(committed.size === 1, 'Idempotency adapter must observe only one distinct committed operation')
    assert((await get().readOfflineState(account.id))?.pending.length === 0, 'Acknowledged retry must remove the queued operation')
  })
}

async function accountIsolation() {
  await isolated(async (get, reopen) => {
    const other = user(202)
    await get().retainOfflineIdentity(account)
    await get().enqueueOfflineCreate<Input>(account.id, { note: 'account A only' })
    await get().retainOfflineIdentity(other)
    assert(await get().readOfflineState(account.id) === null, 'Inactive account queue must not be exposed')
    const otherState = await get().readOfflineState<unknown, Input>(other.id)
    assert(otherState?.pending.length === 0, 'New account must not inherit previous account operations')
    let submitted = 0
    await get().replayOfflineCreates<Input>(other, async () => { submitted++ })
    assert(submitted === 0, 'Account B must never submit account A operations')
    const blocked = await get().replayOfflineCreates<Input>(account, async () => { submitted++ })
    assert(blocked.blocked === 'account' && submitted === 0, 'Supplying the previous account explicitly must not bypass current-account isolation')
    await reopen()
    await get().retainOfflineIdentity(account)
    const restored = await get().readOfflineState<unknown, Input>(account.id)
    assert(restored?.pending.length === 1 && restored.pending[0].input.note === 'account A only', 'Returning to the same account must restore its persisted queue')
    assert(restored.pending[0].accountId === account.id, 'Queued ownership must remain immutable across account switches')
    await get().replayOfflineCreates<Input>(account, async body => {
      assert(body.accountId === account.id, 'Restored operation must submit as its original account')
      submitted++
    })
    assert(Number(submitted) === 1, 'Original account must be able to replay its own operation')
  })
}

async function expiredSessionRetention() {
  await isolated(async (get, reopen) => {
    await get().retainOfflineIdentity(account)
    await get().enqueueOfflineCreate<Input>(account.id, { note: 'first' })
    await get().enqueueOfflineCreate<Input>(account.id, { note: 'second' })
    const original = await get().readOfflineState<unknown, Input>(account.id)
    assert(original?.pending.length === 2, 'Session test must start with two operations')
    const ids = original.pending.map(item => item.operationId).sort().join(',')
    let calls = 0
    const result = await get().replayOfflineCreates<Input>(account, async () => {
      calls++
      throw httpError(401, 'unauthorized')
    })
    assert(result.blocked === 'session' && calls === 1, 'Expired session must pause the whole replay immediately')
    await reopen()
    const expired = await get().readOfflineState<unknown, Input>(account.id)
    assert(expired?.sessionExpired, 'Expired-session state must survive reopening IDB')
    assert(expired.pending.map(item => item.operationId).sort().join(',') === ids, '401 must retain every queued operation with its original ID')
    await get().replayOfflineCreates<Input>(account, async () => { calls++ })
    assert(calls === 1, 'Expired session must not silently retry before same-account reauthentication')
    await get().retainOfflineIdentity(account)
    await get().replayOfflineCreates<Input>(account, async () => { calls++ })
    assert(Number(calls) === 3, 'Same-account reauthentication must allow both retained operations to replay')
    assert((await get().readOfflineState(account.id))?.pending.length === 0, 'Successful reauthentication replay must drain the queue')
  })
}

async function independentItemFailure() {
  await isolated(async (get, reopen) => {
    await get().retainOfflineIdentity(account)
    await get().enqueueOfflineCreate<Input>(account.id, { note: 'invalid category' })
    await get().enqueueOfflineCreate<Input>(account.id, { note: 'valid expense' })
    const attempted: string[] = []
    const result = await get().replayOfflineCreates<Input>(account, async body => {
      attempted.push(body.note)
      if (body.note === 'invalid category') throw httpError(400, 'invalid_input')
      return { expenseId: 2 }
    })
    assert(attempted.length === 2, 'Item failure must not prevent an independent operation from submitting')
    assert(result.failed.length === 1 && result.succeeded.length === 1, 'Replay must report item failure and independent success separately')
    await reopen()
    const remaining = await get().readOfflineState<unknown, Input>(account.id)
    assert(remaining?.pending.length === 1 && remaining.pending[0].input.note === 'invalid category', 'Only the failed item must remain persisted')
    assert(remaining.pending[0].error?.kind === 'item', 'Failed item must retain its actionable error')
    assert(remaining.pending[0].error.status === 400 && remaining.pending[0].error.code === 'invalid_input', 'Failed item must preserve server error details')
  })
}

async function logoutRetentionAndDiscard() {
  await isolated(async (get, reopen) => {
    await get().retainOfflineIdentity(account)
    await get().saveOfflineSnapshot(account.id, { marker: 'logout snapshot' })
    await get().enqueueOfflineCreate<Input>(account.id, { note: 'unsent expense' })
    const initial = await get().readOfflineState<{ marker: string }, Input>(account.id)
    assert(initial?.pending.length === 1, 'Logout test must start with one queued operation')
    const operationId = initial.pending[0].operationId
    let confirmations = 0
    let logoutCalls = 0
    const cancelled = await get().logoutWithOfflineGuard(account.id, count => {
      confirmations++
      assert(count === 1, 'Logout confirmation must include the pending count')
      return false
    }, async () => { logoutCalls++ })
    assert(!cancelled && confirmations === 1 && logoutCalls === 0, 'Cancelled logout must not call the logout transport')
    await reopen()
    const retained = await get().readOfflineState<{ marker: string }, Input>()
    assert(retained?.user.id === account.id && retained.pending[0]?.operationId === operationId, 'Cancelled logout must persist identity and the original queue')
    assert(retained.snapshot?.marker === 'logout snapshot', 'Cancelled logout must preserve cached data')

    const transportError = new TypeError('Logout network failure')
    let caught: unknown
    try {
      await get().logoutWithOfflineGuard(account.id, () => true, async () => {
        logoutCalls++
        throw transportError
      })
    } catch (error) {
      caught = error
    }
    assert(caught === transportError && Number(logoutCalls) === 1, 'Failed logout must propagate the transport failure')
    await reopen()
    const failed = await get().readOfflineState<{ marker: string }, Input>()
    assert(failed?.user.id === account.id && failed.pending[0]?.operationId === operationId, 'Failed logout must preserve persisted identity and queue')
    assert(failed.snapshot?.marker === 'logout snapshot', 'Failed logout must preserve cached data')

    const discarded = await get().logoutWithOfflineGuard(account.id, count => {
      assert(count === 1, 'Confirmed discard must still account for the retained operation')
      return true
    }, async () => {
      logoutCalls++
      const during = await get().readOfflineState<unknown, Input>()
      assert(during?.pending[0]?.operationId === operationId, 'Local data must not be discarded before logout succeeds')
    })
    assert(discarded && Number(logoutCalls) === 2, 'Confirmed logout must invoke the transport and report success')
    await reopen()
    assert(await get().readOfflineState() === null, 'Successful logout must clear the active offline identity')
    await get().retainOfflineIdentity(account)
    const cleared = await get().readOfflineState<{ marker: string }, Input>(account.id)
    assert(cleared?.pending.length === 0 && cleared.snapshot === null, 'Confirmed discard must delete persisted queue and snapshot, not merely hide them')
  })
}

export async function runOfflineQueueChecks() {
  assert(typeof window !== 'undefined' && typeof indexedDB !== 'undefined', 'Run this proof in a real browser with native IndexedDB')
  const passed: string[] = []
  for (const check of [persistenceAndIdempotentRetry, accountIsolation, expiredSessionRetention, independentItemFailure, logoutRetentionAndDiscard]) {
    await check()
    passed.push(check.name)
  }
  return { passed }
}
