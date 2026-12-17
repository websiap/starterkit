import { afterEach, describe, expect, it, vi } from 'vitest'
import { request, RequestError } from '@/ui/shared'

const OFFLINE = 'Koneksi terputus. Periksa internet, lalu coba lagi.'
const failure = (promise: Promise<unknown>) => promise.then(() => { throw new Error('did not fail') }, (error: unknown) => error as Error)
const answer = (body: string, status: number) => vi.stubGlobal('fetch', async () => new Response(body, { status }))

describe('request', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('says the connection failed in the app\'s language, still as a TypeError (the offline start depends on it)', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') })
    const error = await failure(request('/api/x'))
    expect(error).toBeInstanceOf(TypeError)
    expect(error.message).toBe(OFFLINE)
  })

  it('reports an answer that is not JSON as a failed request', async () => {
    for (const status of [502, 200]) {
      answer('<!DOCTYPE html>', status)
      const error = await failure(request('/api/x'))
      expect(error).toBeInstanceOf(RequestError)
      expect(error).toMatchObject({ message: 'Permintaan gagal. Coba lagi.', status, data: {} })
    }
  })

  it('keeps the message and data of the API, and returns the data of a good answer', async () => {
    answer('{"error":"Judul wajib diisi.","field":"title"}', 422)
    expect(await failure(request('/api/x'))).toMatchObject({ message: 'Judul wajib diisi.', status: 422, data: { field: 'title' } })
    answer('{"id":1}', 200)
    expect(await request('/api/x')).toEqual({ id: 1 })
    answer('null', 200)
    expect(await request('/api/x')).toBeNull()
  })
})
