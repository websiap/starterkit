import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { fromSocket, fromWrite, refreshQueue } from './app/refresh'

const url = (path: string) => `/api/ruangtim/${path}`

describe('targeted refresh', () => {
  it('keeps checklist changes and room events out of other rooms and unrelated views', () => {
    const client = new QueryClient()
    client.setQueryData([url('cards/2')], { roomId: 1, id: 2, checklists: [{ id: 4, items: [{ id: 7 }] }] })
    const tick = fromWrite(client, url('checklist-items/7'), { completed: true })
    const event = fromSocket({ t: 'room', roomId: 1, what: 'cards' })
    for (const affected of [tick, event]) {
      for (const key of ['rooms/1/board', 'rooms/1/summary', 'cards/2', 'home/week', 'tugas-saya', 'reports/team', 'activity']) {
        expect(affected(key, undefined), key).toBe(true)
      }
      for (const key of ['rooms/10/board', 'people', 'me', 'conversations', 'conversations/1/messages', 'docs/2']) {
        expect(affected(key, undefined), key).toBe(false)
      }
    }
    expect(tick('cards/20', undefined)).toBe(false)
    expect(event('cards/20', { roomId: 10 })).toBe(false)
    expect(event('cards/20', { roomId: 1 })).toBe(true)
    client.clear()
  })

  it('coalesces both event orders, marks inactive variants stale and follows a slow GET exactly once', async () => {
    vi.useFakeTimers()
    const client = new QueryClient()
    const refresh = refreshQueue(client)
    const key = [url('conversations/1/messages')]
    const other = [url('conversations/10/messages')]
    const board = [url('rooms/1/board')]
    const filtered = [url('notifications?unread=1')]
    for (const k of [key, other, board, filtered]) client.setQueryData(k, 0)
    const first = Promise.withResolvers<number>()
    let reads = 0
    const observer = new QueryObserver(client, { queryKey: key, staleTime: Infinity, queryFn: () => ++reads === 1 ? first.promise : Promise.resolve(reads) })
    const stop = observer.subscribe(() => {})
    try {
      const socket = fromSocket({ t: 'conversation', id: 1, roomId: 1 })
      const write = fromWrite(client, url('conversations/1/messages'), { text: 'test' })
      const finish = refresh.begin(write)
      refresh.enqueue(socket)
      await vi.advanceTimersByTimeAsync(1000)
      expect(reads).toBe(0)
      finish(true)
      await vi.runOnlyPendingTimersAsync()
      expect(reads).toBe(1)
      expect(client.getQueryState(filtered)?.isInvalidated).toBe(true)
      for (const k of [other, board]) expect(client.getQueryState(k)?.isInvalidated).toBe(false)
      refresh.begin(write)(true)
      refresh.enqueue(socket)
      await vi.runOnlyPendingTimersAsync()
      expect(reads).toBe(1)
      first.resolve(1)
      await vi.advanceTimersByTimeAsync(0)
      expect(client.getQueryData(key)).toBe(2)
      expect(reads).toBe(2)
      const denied = refresh.begin(write)
      refresh.enqueue(socket)
      await vi.advanceTimersByTimeAsync(500)
      denied(false)
      await vi.runOnlyPendingTimersAsync()
      expect(client.getQueryData(key)).toBe(3)
      const stalled = refresh.begin(write)
      refresh.enqueue(socket)
      await vi.advanceTimersByTimeAsync(2000)
      expect(client.getQueryData(key)).toBe(4)
      stalled(false)
    } finally {
      stop(); client.clear(); vi.useRealTimers()
    }
  })

  it('does not replay a queued change into a new account with the same URL', async () => {
    vi.useFakeTimers()
    const client = new QueryClient()
    const key = [url('home')]
    try {
      client.setQueryData(key, 'old')
      refreshQueue(client).enqueue(fromSocket({ t: 'notifications', unread: 2 }))
      client.clear()
      client.setQueryData(key, 'new')
      await vi.runOnlyPendingTimersAsync()
      expect(client.getQueryState(key)).toMatchObject({ data: 'new', isInvalidated: false })
    } finally {
      client.clear(); vi.useRealTimers()
    }
  })
})
