import { afterEach, describe, expect, it, vi } from 'vitest'
import { RequestError } from '@/ui/shared'
import { sendStore } from './app/send-store'

const state = { owner: 1 as number | null, down: false, write: vi.fn() }
const { clearSends, getSends, reconcileSends, retrySend, sendEntry } = sendStore(() => state.owner ?? undefined, () => state.down, state.write)

const path = '/api/ruangtim/conversations/1/messages'
const message = (text = 'Sama') => ({ kind: 'message' as const, text, mentions: [2], replyTo: { id: 3, authorName: 'Budi', text: 'Awal', deleted: false } })
const flush = async () => { await Promise.resolve(); await Promise.resolve() }
afterEach(() => { clearSends(); state.owner = 1; state.down = false; state.write.mockReset() })

describe('send lifecycle', () => {
  it('keeps identical consecutive sends distinct and reconciles reversed acknowledgements by IDs only', async () => {
    const first = Promise.withResolvers<{ id: number }>()
    const second = Promise.withResolvers<{ id: number }>()
    state.write.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const a = sendEntry(path, message())
    const b = sendEntry(path, message())
    expect(a.clientId).not.toBe(b.clientId)
    expect(getSends(path).map(send => send.clientId)).toEqual([a.clientId, b.clientId])
    second.resolve({ id: 12 }); await flush()
    expect(getSends(path).map(send => send.status)).toEqual(['pending', 'confirmed'])
    reconcileSends(path, [{ id: 12 }])
    expect(getSends(path).map(send => send.clientId)).toEqual([a.clientId])
    first.resolve({ id: 11 }); await flush()
    reconcileSends(path, [{ id: 11, clientId: a.clientId }])
    expect(getSends(path)).toEqual([])
  })

  it('does not resurrect a socket-confirmed send when its POST acknowledgement is lost', async () => {
    const response = Promise.withResolvers<{ id: number }>()
    state.write.mockReturnValueOnce(response.promise)
    const send = sendEntry(path, message())
    reconcileSends(path, [{ id: 9, clientId: send.clientId }])
    response.reject(new TypeError('Jaringan terputus')); await flush()
    expect(getSends(path)).toEqual([])
  })

  it('retries the original snapshot and ID without replaying in-flight sends', async () => {
    const draft = message('Pertama')
    state.write.mockRejectedValueOnce(new TypeError('Terputus'))
    const send = sendEntry(path, draft)
    draft.text = 'Draf berikutnya'; draft.mentions.push(99); draft.replyTo.id = 99
    await flush()
    expect(getSends(path)[0]?.status).toBe('failed')
    const retry = Promise.withResolvers<{ id: number }>()
    state.write.mockReturnValueOnce(retry.promise)
    retrySend(send.clientId); retrySend(send.clientId)
    expect(state.write).toHaveBeenCalledTimes(2)
    expect(state.write.mock.calls[1]).toEqual([path, 'POST', { clientId: send.clientId, text: 'Pertama', mentions: [2], replyToId: 3 }])
    retry.resolve({ id: 4 }); await flush()
    expect(getSends(path)[0]?.serverId).toBe(4)
  })

  it('scopes failures to owner, target, parent and repeated-event occurrence', async () => {
    state.write.mockRejectedValue(new Error('Terkunci'))
    const event = '/api/ruangtim/events/7/comments?at=1700000000000'
    const content = { type: 'doc' as const, content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Rekap' }] }] }
    const send = sendEntry(event, { kind: 'comment', content, parentId: 6 })
    content.content[0]!.content[0]!.text = 'Berikutnya'
    await flush()
    expect(getSends(path)).toEqual([])
    expect(getSends('/api/ruangtim/events/7/comments?at=1800000000000')).toEqual([])
    state.owner = 2
    expect(getSends(event)).toEqual([])
    state.owner = 1
    retrySend(send.clientId); await flush()
    expect(state.write.mock.calls[1]).toEqual([event, 'POST', { clientId: send.clientId, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Rekap' }] }] }, parentId: 6 }])
  })

  it('refuses offline sends and retries without creating an automatic reconnect queue', async () => {
    state.down = true
    expect(() => sendEntry(path, message())).toThrow()
    expect(state.write).not.toHaveBeenCalled()
    expect(getSends(path)).toEqual([])
    state.down = false
    state.write.mockRejectedValueOnce(new Error('Gagal'))
    const send = sendEntry(path, message()); await flush()
    state.down = true
    expect(() => retrySend(send.clientId)).toThrow()
    state.down = false
    await flush()
    expect(state.write).toHaveBeenCalledTimes(1)
    expect(getSends(path)[0]?.status).toBe('failed')
  })

  it('never retries uploads after a failed acknowledgement', async () => {
    state.write.mockRejectedValueOnce(new TypeError('Terputus'))
    const file = new File(['suara'], 'suara.webm', { type: 'audio/webm' })
    const send = sendEntry(path, { kind: 'upload', file, voice: true, text: '', replyTo: null })
    expect(state.write.mock.calls[0]?.[0]).toBe('/api/ruangtim/conversations/1/files')
    const form = state.write.mock.calls[0]?.[2] as FormData
    expect(form.get('voice')).toBe('1')
    expect(form.has('clientId')).toBe(false)
    await flush()
    expect(getSends(path)[0]?.retryable).toBe(false)
    retrySend(send.clientId)
    expect(state.write).toHaveBeenCalledTimes(1)
  })

  it('reconciles completed uploads only by their server ID', async () => {
    state.write.mockResolvedValueOnce({ id: 23 })
    sendEntry(path, { kind: 'upload', file: new File(['file'], 'catatan.txt'), voice: false, text: 'Catatan', replyTo: null })
    await flush()
    reconcileSends(path, [{ id: 22 }])
    expect(getSends(path)[0]?.status).toBe('confirmed')
    reconcileSends(path, [{ id: 23 }])
    expect(getSends(path)).toEqual([])
  })

  it('does not offer retries for access, validation or duplicate-target refusals', async () => {
    for (const status of [400, 403, 404, 409]) {
      state.write.mockRejectedValueOnce(new RequestError('Ditolak', status, null))
      const send = sendEntry(path, message())
      await flush()
      expect(getSends(path).find(entry => entry.clientId === send.clientId)?.retryable).toBe(false)
      retrySend(send.clientId)
    }
    expect(state.write).toHaveBeenCalledTimes(4)
  })

  it('clears all entries on session/access reset and ignores every late completion', async () => {
    const response = Promise.withResolvers<{ id: number }>()
    state.write.mockReturnValueOnce(response.promise)
    sendEntry(path, message())
    clearSends()
    response.resolve({ id: 42 }); await flush()
    expect(getSends(path)).toEqual([])
  })
})
