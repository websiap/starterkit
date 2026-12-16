import { describe, expect, it, vi } from 'vitest'
import { RequestError } from '@/ui/shared'
import { createStore } from './app/create-store'

const draft = { kind: 'card', parent: 7, name: 'Ukur', path: '/api/ruangtim/cards', body: { listId: 7, name: 'Ukur' } } as const
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }

describe('rapid entry', () => {
  it('renders identical drafts separately and submits in order within one list, independently of other lists', async () => {
    const first = Promise.withResolvers<{ id: number }>()
    const write = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce({ id: 2 }).mockResolvedValueOnce({ id: 3 })
    const queue = createStore(() => 9, write)
    const a = queue.add(draft), b = queue.add(draft)
    queue.add({ ...draft, parent: 8, body: { ...draft.body, listId: 8 } })
    expect(a.clientId).not.toBe(b.clientId)
    expect(queue.rows('card', 7, []).map(r => r.name)).toEqual(['Ukur', 'Ukur'])
    expect(write.mock.calls.map(call => call[2].listId)).toEqual([7, 8])
    expect(queue.rows('card', 7, [{ id: 1, clientId: a.clientId }]).map(r => r.clientId)).toEqual([b.clientId])
    first.resolve({ id: 1 }); await flush()
    expect(write.mock.calls.map(call => call[2].listId)).toEqual([7, 8, 7])
    expect(queue.rows('card', 7, [{ id: 1 }, { id: 3 }])).toEqual([])
  })

  it('keeps the failed name and retries once with the original ID even after losing the response', async () => {
    const write = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue({ id: 42 })
    const queue = createStore(() => 4, write)
    const row = queue.add(draft)
    await flush()
    expect(queue.rows('card', 7, [])[0]).toMatchObject({ name: 'Ukur', status: 'failed', retryable: true })
    queue.retry(row.clientId); queue.retry(row.clientId); await flush()
    expect(write).toHaveBeenCalledTimes(2)
    expect(write.mock.calls[1]![2]).toEqual({ ...draft.body, clientId: row.clientId })
    expect(queue.rows('card', 7, [{ id: 42 }])).toEqual([])
  })

  it('accepts a socket echo before the HTTP response without resurrecting a failed row or repeating success', async () => {
    const result = Promise.withResolvers<{ id: number }>()
    const onSaved = vi.fn()
    const queue = createStore(() => 4, () => result.promise)
    const { clientId } = queue.add({ ...draft, onSaved })
    queue.reconcile('card', 7, [{ id: 15, clientId }])
    result.reject(new TypeError('lost response')); await flush()
    expect(queue.rows('card', 7, [])).toEqual([])
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(15, clientId)
  })

  it('does not replay offline or after a session reset, including deferred writes', async () => {
    let online = true
    const result = Promise.withResolvers<{ id: number }>()
    const write = vi.fn().mockReturnValue(result.promise)
    const queue = createStore(() => online ? 1 : undefined, write)
    queue.add(draft); queue.add(draft)
    online = false
    expect(() => queue.add(draft)).toThrow()
    queue.clear(); online = true
    result.resolve({ id: 52 }); await flush()
    expect(write).toHaveBeenCalledTimes(1)
    expect(queue.rows('card', 7, [])).toEqual([])
  })

  it('does not retry a forbidden create or hide an unrelated item with the same numeric ID', async () => {
    const write = vi.fn().mockRejectedValue(new RequestError('Ditolak.', 403, null))
    const queue = createStore(() => 4, write)
    const row = queue.add({ ...draft, kind: 'item' })
    await flush(); queue.retry(row.clientId)
    expect(write).toHaveBeenCalledTimes(1)
    expect(queue.rows('card', 7, [])).toEqual([])
    expect(queue.rows('item', 7, [{ id: 7 }])[0]).toMatchObject({ retryable: false, error: 'Ditolak.' })
    queue.dismiss(row.clientId)
    expect(queue.rows('item', 7, [])).toEqual([])
  })
})
