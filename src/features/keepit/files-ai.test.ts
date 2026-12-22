import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { database } from '@/server/db'
import { failure, fakeAi, fileKeys, inDb, jobList as allJobs, PDF, PNG, runJobs, twoUsers, uploadFile } from './testing'

type Part = { type: string; text?: string; image_url?: { url: string } }
const model = vi.fn<(name: string, input: { messages: { content: string | Part[] }[]; response_format: { json_schema: { schema: { required: string[] } } } }) => Promise<unknown>>()
const answer = (content: object) => model.mockImplementation(async () => ({ choices: [{ message: { content: JSON.stringify(content) } }] }))
const jobList = async () => (await allJobs()).filter(job => job.kind !== 'embed')
const asked = (index = 0) => {
  const { messages, response_format } = model.mock.calls[index]![1]
  return { system: messages[0]!.content as string, content: messages[1]!.content, wants: response_format.json_schema.schema.required }
}
const TEXT = 'Perjanjian sewa rumah di Bandung. '.repeat(60)
let fakes: Awaited<ReturnType<typeof fakeAi>>

beforeEach(async () => {
  model.mockReset()
  answer({ tags: ['Struk'], text: 'Struk belanja. INDOMARET 12500' })
  fakes = await fakeAi(model)
  fakes.pdf.mockResolvedValue({ format: 'markdown', data: TEXT })
})

async function saved(content = PNG, name = 'struk.png', on = true) {
  if (on) await inDb(sql => putSetting(sql, 'keepit.ai', true, null))
  const users = await twoUsers()
  const { assetId } = await uploadFile(users.key, content, name)
  const { id: bookmarkId } = await users.app.bookmarks.createBookmark.mutate({ type: 'asset', assetType: content === PDF ? 'pdf' : 'image', assetId, note: 'catatan pribadi' })
  const get = async () => {
    const { tags, summary, taggingStatus, summarizationStatus } = await users.app.bookmarks.getBookmark.query({ bookmarkId })
    return { tags: tags.map(tag => tag.name), summary, taggingStatus, summarizationStatus }
  }
  const finds = async (text: string) => (await users.app.bookmarks.searchBookmarks.query({ text })).bookmarks.length
  return { ...users, assetId, bookmarkId, get, finds }
}

describe('pictures', () => {
  it('are shown to the model, which tags them and says what they show', async () => {
    const { app, get, finds } = await saved()
    await app.prompts.create.mutate({ text: 'Aturan gambar', appliesTo: 'images' })
    await app.prompts.create.mutate({ text: 'Aturan teks', appliesTo: 'text' })
    expect(await get()).toMatchObject({ taggingStatus: 'pending' })
    await runJobs()
    expect(model).toHaveBeenCalledTimes(1)
    const { system, content, wants } = asked()
    expect(wants).toEqual(['tags', 'text'])
    expect(system).toContain('Aturan gambar')
    expect(system).not.toContain('Aturan teks')
    const [text, image] = content as Part[]
    expect(text!.text).toContain('struk.png')
    const [head, data] = image!.image_url!.url.split(',')
    expect(head).toBe('data:image/png;base64')
    expect(Uint8Array.from(atob(data!), char => char.charCodeAt(0))).toEqual(PNG)
    expect(JSON.stringify(model.mock.calls)).not.toContain('catatan pribadi')
    expect(await get()).toEqual({ tags: ['Struk'], summary: null, taggingStatus: 'success', summarizationStatus: null })
    expect(await finds('indomaret')).toBe(1)
    expect(await jobList()).toEqual([])
  })

  it('stay whole when they are large', async () => {
    const large = new Uint8Array(100_000).map((_, index) => index % 251)
    large.set(PNG.subarray(0, 8))
    await saved(large, 'besar.png')
    await runJobs()
    const url = (asked().content as Part[])[1]!.image_url!.url
    expect(Uint8Array.from(atob(url.split(',')[1]!), char => char.charCodeAt(0))).toEqual(large)
  })

  it('are left alone when animated or too large', async () => {
    const { get, bookmarkId, app, key } = await saved(Uint8Array.from('GIF89a' + 'x'.repeat(50), char => char.charCodeAt(0)), 'a.gif')
    await runJobs()
    expect(await get()).toMatchObject({ taggingStatus: 'success', tags: [] })
    const { assetId } = await uploadFile(key, PNG)
    const other = await app.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'image', assetId })
    await inDb(sql => sql.exec('UPDATE kp_assets SET size = 9000000 WHERE id = ?', assetId))
    await runJobs()
    expect((await app.bookmarks.getBookmark.query({ bookmarkId: other.id })).taggingStatus).toBe('success')
    expect(model).not.toHaveBeenCalled()
    expect(await failure(app.bookmarks.summarizeBookmark.mutate({ bookmarkId }))).toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('fail when the file is gone from storage', async () => {
    const { get } = await saved()
    await env.FILES.delete(await fileKeys())
    for (let i = 0; i < 3; i++) await runJobs()
    expect(await get()).toMatchObject({ taggingStatus: 'failure' })
    expect(await database(env).keepitAiStatus()).toMatchObject({ error: 'The file could not be opened.' })
    expect(model).not.toHaveBeenCalled()
  })
})

describe('PDFs', () => {
  it('are read once, then tagged and summarized like an article', async () => {
    answer({ tags: ['Sewa'], summary: 'Perjanjian sewa.' })
    const { app, get, finds, bookmarkId } = await saved(PDF, 'sewa.pdf')
    await runJobs()
    expect(model).not.toHaveBeenCalled()
    expect(await get()).toMatchObject({ taggingStatus: 'pending' })
    expect(await finds('bandung')).toBe(1)
    model.mockRejectedValueOnce(new Error('3040: busy'))
    await runJobs()
    await runJobs()
    expect(fakes.pdf).toHaveBeenCalledTimes(1)
    expect(new Uint8Array(await fakes.pdf.mock.calls[0]![0].blob.arrayBuffer())).toEqual(PDF)
    expect(asked(1)).toMatchObject({ wants: ['tags', 'summary'], content: expect.stringContaining('Bandung') })
    expect(await get()).toEqual({ tags: ['Sewa'], summary: 'Perjanjian sewa.', taggingStatus: 'success', summarizationStatus: 'success' })
    // Reading the text does not count as a call.
    expect(await database(env).keepitAiStatus()).toMatchObject({ used: 2 })
    answer({ summary: 'Baru.' })
    expect(await app.bookmarks.summarizeBookmark.mutate({ bookmarkId })).toEqual({ summary: 'Baru.' })
  })

  it('without text are not asked about, and unreadable ones fail', async () => {
    fakes.pdf.mockResolvedValue({ format: 'markdown', data: ' \n' })
    const { get, app, key } = await saved(PDF, 'pindaian.pdf')
    await runJobs()
    await runJobs()
    expect(await get()).toMatchObject({ taggingStatus: 'success', tags: [] })
    fakes.pdf.mockResolvedValue({ format: 'error', error: 'encrypted' })
    const { assetId } = await uploadFile(key, PDF, 'kunci.pdf')
    const { id } = await app.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'pdf', assetId })
    for (let i = 0; i < 3; i++) await runJobs()
    expect((await app.bookmarks.getBookmark.query({ bookmarkId: id })).taggingStatus).toBe('failure')
    expect(await database(env).keepitAiStatus()).toMatchObject({ error: expect.stringContaining('encrypted') })
    expect(model).not.toHaveBeenCalled()
  })

  it('may be deleted while they are read', async () => {
    const { app, bookmarkId } = await saved(PDF, 'sewa.pdf')
    fakes.pdf.mockImplementationOnce(async () => { await app.bookmarks.deleteBookmark.mutate({ bookmarkId }); return { format: 'markdown', data: TEXT } })
    await runJobs()
    await runJobs()
    expect(await jobList()).toEqual([])
    expect(await inDb(sql => sql.exec('SELECT * FROM kp_asset_texts').toArray())).toEqual([])
  })
})

it('files from before the AI was on belong to the older bookmarks', async () => {
  const { get } = await saved(PNG, 'lama.png', false)
  await inDb(sql => putSetting(sql, 'keepit.ai', true, null))
  await runJobs()
  expect(model).not.toHaveBeenCalled()
  expect(await database(env).keepitAiStatus()).toMatchObject({ left: 1 })
  await database(env).keepitRunBacklog(true)
  await runJobs()
  expect(await get()).toMatchObject({ tags: ['Struk'] })
})
