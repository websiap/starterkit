import { env } from 'cloudflare:workers'
import { describe, expect, it, vi } from 'vitest'
import { UPLOAD_MAX } from './contract'
import { failure, fileKeys, getFile, inDb, jobList, PDF, PNG, postFile, runJobs, twoUsers, uploadFile } from './testing'

const DAY = 24 * 60 * 60 * 1000

describe('files', () => {
  it('takes an image, makes a bookmark of it, and gives it back to its owner only', async () => {
    const { app, other, key, otherKey, userId } = await twoUsers()
    const sent = await postFile(key, PNG, { name: 'Foto kopi ☕.png', type: 'text/html' })
    const uploaded = await sent.json<{ assetId: string }>()
    // The type comes from the bytes, not from what the app claims.
    expect(uploaded).toEqual({ assetId: expect.stringMatching(/^[0-9A-Za-z]{22}$/), contentType: 'image/png', size: PNG.length, fileName: 'Foto kopi ☕.png' })
    const { assetId } = uploaded
    expect(await fileKeys()).toEqual([`${userId}/${assetId}`])

    expect(await failure(other.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'image', assetId }))).toEqual({ code: 'NOT_FOUND', message: 'Asset not found' })
    expect(await failure(app.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'pdf', assetId }))).toMatchObject({ code: 'BAD_REQUEST' })
    const saved = await app.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'image', assetId, source: 'mobile' })
    expect(saved).toMatchObject({
      alreadyExists: false, title: null, assets: [{ id: assetId, assetType: 'bookmarkAsset', fileName: 'Foto kopi ☕.png', size: PNG.length }],
      content: { type: 'asset', assetType: 'image', assetId, fileName: 'Foto kopi ☕.png', sourceUrl: null, size: PNG.length, content: null },
    })
    // One file, one bookmark.
    expect(await failure(app.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'image', assetId }))).toMatchObject({ code: 'NOT_FOUND' })

    const response = await getFile(key, assetId)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG)
    expect(Object.fromEntries(['content-type', 'content-length', 'x-content-type-options', 'cache-control'].map(name => [name, response.headers.get(name)]))).toEqual({
      'content-type': 'image/png', 'content-length': String(PNG.length), 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=31536000, immutable',
    })
    expect(response.headers.get('content-security-policy')).toContain('sandbox')
    expect((await getFile(otherKey, assetId)).status).toBe(404)
    expect((await getFile(null, assetId)).status).toBe(401)
    expect((await getFile(key, 'nothing')).status).toBe(404)
  })

  it('answers a part of a file', async () => {
    const { key } = await twoUsers()
    const { assetId, contentType } = await uploadFile(key, PDF, 'a.pdf')
    expect(contentType).toBe('application/pdf')
    const part = async (range: string) => {
      const response = await getFile(key, assetId, range)
      return { status: response.status, range: response.headers.get('content-range'), text: await response.text() }
    }
    expect(await part('bytes=0-4')).toEqual({ status: 206, range: `bytes 0-4/${PDF.length}`, text: '%PDF-' })
    expect(await part('bytes=-3')).toEqual({ status: 206, range: `bytes ${PDF.length - 3}-${PDF.length - 1}/${PDF.length}`, text: '789' })
    expect(await part(`bytes=${PDF.length - 2}-9999`)).toMatchObject({ status: 206, text: '89' })
    expect(await part('bytes=9999-')).toEqual({ status: 416, range: `bytes */${PDF.length}`, text: '' })
    // Not understood: the whole file.
    expect(await part('lines=1-2')).toMatchObject({ status: 200, range: null })
  })

  it('refuses other files, large ones, and callers without a key', async () => {
    const { key } = await twoUsers()
    const large = new Uint8Array(UPLOAD_MAX + 1)
    large.set(PNG)
    for (const [answer, status] of [
      [postFile(null, PNG), 401], [postFile('kp_wrong', PNG), 401], [postFile(key, PNG, { field: 'other' }), 400],
      [postFile(key, new TextEncoder().encode('<svg onload=alert(1)>'), { type: 'image/png' }), 400], [postFile(key, new Uint8Array()), 400], [postFile(key, large), 413],
    ] as const) {
      const response = await answer
      expect(response.status).toBe(status)
      expect(await response.json()).toEqual({ error: expect.any(String) })
    }
    expect(await fileKeys()).toEqual([])
  })

  it('leaves no file behind when its row cannot be written', async () => {
    const { key } = await twoUsers()
    await inDb(sql => sql.exec("CREATE TRIGGER full BEFORE INSERT ON kp_assets BEGIN SELECT RAISE(ABORT, 'full'); END"))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await postFile(key, PNG)).status).toBe(500)
    expect(await fileKeys()).toEqual([])
  })

  it('deletes an upload nobody used after a day, and a used one with its bookmark', async () => {
    const { app, key } = await twoUsers()
    const { assetId } = await uploadFile(key, PNG)
    const [job] = await jobList()
    expect(job).toMatchObject({ kind: 'orphan', ref: assetId })
    expect(Math.abs(job!.run_at - Date.now() - DAY)).toBeLessThan(60_000)
    await runJobs({ onlyDue: true })
    expect(await fileKeys()).toHaveLength(1)
    await runJobs()
    await runJobs()
    expect(await fileKeys()).toEqual([])
    expect((await getFile(key, assetId)).status).toBe(404)

    const used = await uploadFile(key, PNG)
    const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'image', assetId: used.assetId })
    expect(await jobList()).toEqual([])
    await app.bookmarks.deleteBookmark.mutate({ bookmarkId })
    await runJobs()
    expect(await fileKeys()).toEqual([])
    expect(await jobList()).toEqual([])
  })

  it('keeps trying to delete a file when R2 fails', async () => {
    const { app, key } = await twoUsers()
    const { assetId } = await uploadFile(key, PNG)
    const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'image', assetId })
    await app.bookmarks.deleteBookmark.mutate({ bookmarkId })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = vi.spyOn(Object.getPrototypeOf(env.FILES) as R2Bucket, 'delete').mockRejectedValue(new Error('R2 is down'))
    await runJobs()
    broken.mockRestore()
    const [job] = await jobList()
    expect(job).toMatchObject({ kind: 'delete_object', attempts: 1 })
    expect(job!.run_at).toBeGreaterThan(Date.now())
    await runJobs()
    expect(await fileKeys()).toEqual([])
  })

  it('counts in the statistics', async () => {
    const { app, other, key } = await twoUsers()
    await uploadFile(key, PNG)
    await uploadFile(key, PDF)
    expect(await app.users.stats.query()).toMatchObject({
      totalAssetSize: PNG.length + PDF.length,
      assetsByType: [{ type: 'application/pdf', count: 1, totalSize: PDF.length }, { type: 'image/png', count: 1, totalSize: PNG.length }],
    })
    expect((await other.users.stats.query()).totalAssetSize).toBe(0)
  })
})
