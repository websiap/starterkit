import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { database } from '@/server/db'
import { call } from '../../../tests/helpers'
import type { AiStatus, UserSettings } from './contract'
import { failure, fakeAi, inDb, jobList as allJobs, main, runJobs, serve, twoUsers } from './testing'

const URL_A = 'https://site.test/a'
const PARAGRAPHS = Array.from({ length: 12 }, (_, i) => `<p>Kopi tubruk nomor ${i} diseduh dengan air panas, lalu dibiarkan sebentar sampai ampasnya turun ke dasar gelas.</p>`).join('')
const html = (body: string, status = 200) => () => new Response(body, { status, headers: { 'Content-Type': 'text/html' } })
const page = (title: string, paragraphs = PARAGRAPHS) => html(`<html><head><title>${title}</title></head><body><article><h1>${title}</h1>${paragraphs}</article></body></html>`)

type Call = { messages: { role: string; content: string }[]; response_format: { json_schema: { schema: { required: string[] } } }; chat_template_kwargs: object }
const model = vi.fn<(name: string, input: Call) => Promise<unknown>>()
const says = (content: unknown) => ({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) }, finish_reason: 'stop' }] })
const answer = (content: unknown) => model.mockImplementation(async () => says(content))
const asked = (index = 0) => {
  const input = model.mock.calls[index]![1]
  return { system: input.messages[0]!.content, content: input.messages[1]!.content, wants: input.response_format.json_schema.schema.required }
}

beforeEach(async () => {
  model.mockReset()
  answer({ tags: ['kopi tubruk', 'minuman'], summary: 'Cara menyeduh kopi tubruk.' })
  await fakeAi(model)
})

/** Without the jobs for vectors (semantic.test.ts). */
const jobList = async () => (await allJobs()).filter(job => !['embed', 'delete_vector'].includes(job.kind))
const turnOn = (perDay = 300) => inDb(sql => { putSetting(sql, 'keepit.ai', true, null); putSetting(sql, 'keepit.aiPerDay', perDay, null) })
type Users = Awaited<ReturnType<typeof twoUsers>>
const get = async ({ app }: Pick<Users, 'app'>, bookmarkId: string) => {
  const { tags, summary, taggingStatus, summarizationStatus } = await app.bookmarks.getBookmark.query({ bookmarkId })
  return { tags: tags.map(tag => `${tag.name}:${tag.attachedBy}`), summary, taggingStatus, summarizationStatus }
}
const saveLink = async ({ app }: Pick<Users, 'app'>, url = URL_A, more = {}) => (await app.bookmarks.createBookmark.mutate({ type: 'link', url, ...more })).id
const saveNote = async ({ app }: Pick<Users, 'app'>, text = 'Resep rendang padang', more = {}) => (await app.bookmarks.createBookmark.mutate({ type: 'text', text, ...more })).id
const settings = ({ app }: Users, changes: Partial<UserSettings>) => app.users.updateSettings.mutate(changes)
/** Reads the page, then asks the model. */
const settle = async () => { await runJobs(); await runJobs() }
const waiting = async () => (await jobList()).filter(job => job.kind.startsWith('ai'))

describe('tagging and summarizing', () => {
  it('is off unless an admin turns it on', async () => {
    serve({ [URL_A]: page('Kopi') })
    const users = await twoUsers()
    expect((await users.app.config.clientConfig.query()).inference).toEqual({ isConfigured: false, inferredTagLang: 'indonesian', enableAutoTagging: false, enableAutoSummarization: false })
    const id = await saveLink(users)
    await saveNote(users)
    await settle()
    expect(model).not.toHaveBeenCalled()
    expect(await get(users, id)).toEqual({ tags: [], summary: null, taggingStatus: null, summarizationStatus: null })
    expect(await failure(users.app.bookmarks.summarizeBookmark.mutate({ bookmarkId: id }))).toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('asks once for a link, about its article, and never sends the private note', async () => {
    await turnOn()
    serve({ [URL_A]: page('Kopi'), [`${URL_A}?token=rahasia`]: page('Kopi') })
    const users = await twoUsers()
    expect((await users.app.config.clientConfig.query()).inference).toMatchObject({ isConfigured: true, enableAutoTagging: true, enableAutoSummarization: true })
    const id = await saveLink(users, `${URL_A}?token=rahasia`, { note: 'catatan pribadi' })
    await runJobs()
    expect(await get(users, id)).toMatchObject({ taggingStatus: 'pending' })
    await runJobs()
    expect(await get(users, id)).toEqual({ tags: ['Kopi Tubruk:ai', 'Minuman:ai'], summary: 'Cara menyeduh kopi tubruk.', taggingStatus: 'success', summarizationStatus: 'success' })
    expect(model).toHaveBeenCalledTimes(1)
    expect(model.mock.calls[0]![1].chat_template_kwargs).toEqual({ enable_thinking: false })
    expect(asked()).toMatchObject({ content: expect.stringContaining('ampasnya'), wants: ['tags', 'summary'], system: expect.stringContaining('indonesian') })
    expect(JSON.stringify(model.mock.calls)).not.toMatch(/catatan pribadi|rahasia/)
    expect((await users.app.bookmarks.searchBookmarks.query({ text: 'menyeduh' })).bookmarks).toHaveLength(1)
    expect((await users.app.bookmarks.searchBookmarks.query({ text: '#Minuman' })).bookmarks).toHaveLength(1)
    expect(await jobList()).toEqual([])
  })

  it('tags a note, without a summary', async () => {
    await turnOn()
    const users = await twoUsers()
    const id = await saveNote(users)
    expect(await get(users, id)).toMatchObject({ taggingStatus: 'pending' })
    await runJobs()
    expect(asked()).toMatchObject({ wants: ['tags'], content: expect.stringContaining('rendang') })
    expect(await get(users, id)).toMatchObject({ taggingStatus: 'success', summary: null, summarizationStatus: null })
  })

  it('waits for the browser, so that a page is asked about once', async () => {
    await turnOn()
    await inDb(sql => putSetting(sql, 'keepit.renderer', 'cloudflare', null))
    await runInDurableObject(main(), instance => { Object.defineProperty((instance as unknown as { env: object }).env, 'BROWSER', { value: { quickAction: async () => Response.json({ success: true, result: await page('Rendered')().text(), meta: { status: 200 } }) }, configurable: true }) })
    serve({ [URL_A]: html('<html><head><title>Shell</title><meta name="description" content="Kosong"></head><body></body></html>') })
    const users = await twoUsers()
    const id = await saveLink(users)
    await runJobs()
    expect((await jobList()).map(job => job.kind)).toEqual(['ai', 'render'])
    await settle()
    expect(model).toHaveBeenCalledTimes(1)
    expect(asked().content).toContain('ampasnya')
    expect(await get(users, id)).toMatchObject({ taggingStatus: 'success' })
  })

  it('does not ask about a page that says nothing, nor summarize a short or summarized one', async () => {
    await turnOn()
    serve({ [URL_A]: html('<html><head><title>Kosong</title></head><body></body></html>'), 'https://site.test/short': html('<html><head><title>S</title><meta name="description" content="Singkat saja"></head><body></body></html>'), 'https://site.test/done': page('Done') })
    const users = await twoUsers()
    const [empty, short, done] = [await saveLink(users), await saveLink(users, 'https://site.test/short'), await saveLink(users, 'https://site.test/done', { summary: 'Milik saya' })]
    await settle()
    expect(await get(users, empty)).toEqual({ tags: [], summary: null, taggingStatus: 'success', summarizationStatus: null })
    expect(await get(users, short)).toMatchObject({ summary: null, taggingStatus: 'success' })
    expect(await get(users, done)).toMatchObject({ summary: 'Milik saya', taggingStatus: 'success' })
    expect(model.mock.calls.map((_, index) => asked(index).wants)).toEqual([['tags'], ['tags']])
  })

  it('uses the tags there are, replaces its own, and leaves those of people', async () => {
    await turnOn()
    const users = await twoUsers()
    const { app } = users
    await app.tags.create.mutate({ name: 'web-dev' })
    answer({ tags: ['#Web Dev', 'Resep', 'https://spam.test', '!!', 7, 'x'.repeat(51), 'webdev'] })
    const bookmarkId = await saveNote(users)
    await app.bookmarks.updateTags.mutate({ bookmarkId, attach: [{ tagName: 'Punya saya' }], detach: [] })
    await runJobs()
    expect((await get(users, bookmarkId)).tags.sort()).toEqual(['Punya saya:human', 'Resep:ai', 'web-dev:ai'])
    answer({ tags: ['punya saya', 'a1', 'a2', 'a3', 'a4', 'a5'] })
    await inDb(sql => sql.exec("UPDATE kp_bookmarks SET tagging_status = 'failure'"))
    await database(env).keepitRunBacklog(true)
    await settle()
    expect((await get(users, bookmarkId)).tags.sort()).toEqual(['A1:ai', 'A2:ai', 'A3:ai', 'A4:ai', 'Punya saya:human'])
    // The tags in use were offered.
    expect(asked(1).system).toContain('"Resep"')
  })

  it.each([['lowercase-hyphens', 'machine-learning'], ['lowercase-underscores', 'machine_learning'], ['titlecase-hyphens', 'Machine-Learning'], ['camelCase', 'machineLearning'], ['as-generated', 'machine Learning']] as const)('writes new tags in the style %s', async (tagStyle, name) => {
    await turnOn()
    const users = await twoUsers()
    await settings(users, { tagStyle })
    answer({ tags: ['machine Learning'] })
    const id = await saveNote(users)
    await runJobs()
    expect((await get(users, id)).tags).toEqual([`${name}:ai`])
  })

  it('keeps to chosen tags, the language, and the rules of the user', async () => {
    await turnOn()
    const users = await twoUsers()
    const { app, other } = users
    const tag = await app.tags.create.mutate({ name: 'Masakan' })
    await settings(users, { curatedTagIds: [tag.id], inferredTagLang: 'english' })
    await app.prompts.create.mutate({ text: 'Aturan tag', appliesTo: 'all_tagging' })
    await app.prompts.create.mutate({ text: 'Aturan ringkasan', appliesTo: 'summary' })
    const off = await app.prompts.create.mutate({ text: 'Aturan mati', appliesTo: 'text' })
    await app.prompts.update.mutate({ promptId: off.id, enabled: false })
    await other.prompts.create.mutate({ text: 'Aturan orang lain', appliesTo: 'text' })
    answer({ tags: ['masakan', 'Resep'] })
    const id = await saveNote(users)
    await runJobs()
    expect((await get(users, id)).tags).toEqual(['Masakan:ai'])
    expect(asked().system).toMatch(/english[\s\S]*"Masakan"[\s\S]*Aturan tag/)
    expect(asked().system).not.toMatch(/Aturan (ringkasan|mati|orang lain)/)
  })

  it('leaves out what a user turned off', async () => {
    await turnOn()
    serve({ [URL_A]: page('Kopi'), 'https://site.test/b': page('B') })
    const users = await twoUsers()
    await settings(users, { autoTaggingEnabled: false })
    const id = await saveLink(users)
    await settle()
    expect(asked().wants).toEqual(['summary'])
    expect(await get(users, id)).toEqual({ tags: [], summary: 'Cara menyeduh kopi tubruk.', taggingStatus: null, summarizationStatus: 'success' })
    await settings(users, { autoSummarizationEnabled: false })
    await saveLink(users, 'https://site.test/b')
    await settle()
    expect(model).toHaveBeenCalledTimes(1)
  })

  it('takes only plain text from a summary', async () => {
    await turnOn()
    serve({ [URL_A]: page('Kopi') })
    const users = await twoUsers()
    answer(`Tentu:\n\`\`\`json\n${JSON.stringify({ tags: [], summary: `Klik [di sini](https://spam.test/x) <b>atau</b> https://spam.test sekarang. ${'kata '.repeat(300)}` })}\n\`\`\``)
    const id = await saveLink(users)
    await settle()
    const { summary } = await get(users, id)
    expect(summary).toMatch(/^Klik di sini atau sekarang\. kata .*…$/)
    expect(summary!.length).toBeLessThanOrEqual(1000)
  })
})

describe('when the model does not answer', () => {
  it.each([['an error', () => model.mockRejectedValue(new Error('3040: Capacity temporarily exceeded'))], ['no JSON', () => answer('Maaf, tidak bisa.')], ['no tags', () => answer({ summary: 'x' })], ['nothing', () => model.mockResolvedValue({})]])('tries three times on %s, then gives up', async (_, broken) => {
    await turnOn()
    broken()
    const users = await twoUsers()
    const id = await saveNote(users)
    await settle()
    expect(await get(users, id)).toMatchObject({ taggingStatus: 'pending' })
    await runJobs()
    expect(model).toHaveBeenCalledTimes(3)
    expect(await get(users, id)).toMatchObject({ taggingStatus: 'failure', summarizationStatus: null })
    expect(await jobList()).toEqual([])
    expect(await database(env).keepitAiStatus()).toMatchObject({ used: 3, error: expect.any(String), exhausted: false })
  })

  it('waits for tomorrow when the free neurons are used up', async () => {
    await turnOn()
    model.mockRejectedValue(new Error('3036: You have used up your daily free allocation of 10,000 neurons.'))
    const users = await twoUsers()
    const [first, second] = [await saveNote(users), await saveNote(users, 'Lain')]
    await inDb(sql => sql.exec("UPDATE kp_jobs SET run_at = ? WHERE ref = ?", Date.now() + 60_000, second))
    await runJobs({ onlyDue: true })
    expect(await get(users, first)).toMatchObject({ taggingStatus: null })
    await runJobs()
    expect(model).toHaveBeenCalledTimes(1)
    expect(await get(users, second)).toMatchObject({ taggingStatus: null })
    // A new one does not make the app wait either.
    expect(await get(users, await saveNote(users, 'Baru'))).toMatchObject({ taggingStatus: null })
    const midnight = (Math.floor(Date.now() / 86_400_000) + 1) * 86_400_000
    expect((await waiting()).map(job => [job.run_at, job.attempts])).toEqual([[midnight, 0], [midnight, 0], [midnight, 0]])
    // The next day.
    answer({ tags: ['Besok'] })
    await inDb(sql => sql.exec("UPDATE kp_ai_days SET day = '2000-01-01'"))
    await runJobs()
    expect((await get(users, first)).tags).toEqual(['Besok:ai'])
    expect((await get(users, second)).tags).toEqual(['Besok:ai'])
  })

  it('keeps to the limit of the day', async () => {
    await turnOn(1)
    const users = await twoUsers()
    const first = await saveNote(users)
    await runJobs()
    const second = await saveNote(users, 'Kedua')
    await runJobs()
    expect(model).toHaveBeenCalledTimes(1)
    expect(await get(users, second)).toMatchObject({ taggingStatus: null })
    expect(await failure(users.app.bookmarks.summarizeBookmark.mutate({ bookmarkId: first }))).toMatchObject({ code: 'TOO_MANY_REQUESTS' })
  })

  it('stops when the AI is turned off meanwhile', async () => {
    await turnOn()
    const users = await twoUsers()
    const id = await saveNote(users)
    await inDb(sql => putSetting(sql, 'keepit.ai', false, null))
    await runJobs()
    expect(model).not.toHaveBeenCalled()
    expect(await get(users, id)).toMatchObject({ taggingStatus: null })
    expect(await jobList()).toEqual([])
  })
})

describe('changes while the model reads', () => {
  /** Runs the job and does `change` before the model answers. */
  async function during(change: () => Promise<unknown>) {
    model.mockImplementationOnce(async () => { await change(); return says({ tags: ['Basi'], summary: 'Basi' }) })
    await runJobs()
  }

  it('forgets a deleted bookmark', async () => {
    await turnOn()
    const users = await twoUsers()
    const bookmarkId = await saveNote(users)
    await during(() => users.app.bookmarks.deleteBookmark.mutate({ bookmarkId }))
    expect((await users.app.tags.list.query({})).tags).toEqual([])
    expect(await jobList()).toEqual([])
  })

  it('asks again about a changed note, and drops the first answer', async () => {
    await turnOn()
    const users = await twoUsers()
    const bookmarkId = await saveNote(users)
    await during(() => users.app.bookmarks.updateBookmark.mutate({ bookmarkId, text: 'Sekarang tentang kopi' }))
    expect(await get(users, bookmarkId)).toMatchObject({ tags: [], taggingStatus: 'pending' })
    await runJobs()
    expect(asked(1).content).toContain('tentang kopi')
    expect((await get(users, bookmarkId)).tags).toEqual(['Kopi Tubruk:ai', 'Minuman:ai'])
  })

  it('drops an answer about the old page when the link is read again', async () => {
    await turnOn()
    serve({ [URL_A]: page('Kopi') })
    const users = await twoUsers()
    const bookmarkId = await saveLink(users)
    await runJobs()
    await during(async () => {
      serve({})
      await users.app.bookmarks.recrawlBookmark.mutate({ bookmarkId })
    })
    await settle()
    // The page is gone: nothing is left pending.
    expect(await get(users, bookmarkId)).toMatchObject({ tags: [], summary: null, taggingStatus: null })
  })
})

describe('older bookmarks', () => {
  const status = () => database(env).keepitAiStatus()

  it('are asked about one by one after an admin starts it, the newest first', async () => {
    const users = await twoUsers()
    const old = await saveNote(users, 'Tua', { createdAt: new Date('2020-01-01') })
    const newer = await saveNote(users, 'Muda', { createdAt: new Date('2024-01-01') })
    await turnOn()
    await runJobs()
    expect(model).not.toHaveBeenCalled()
    expect(await status()).toMatchObject({ left: 2, running: false })
    expect(await database(env).keepitRunBacklog(true)).toMatchObject({ left: 2, running: true })
    await runJobs()
    expect(await get(users, newer)).toMatchObject({ taggingStatus: 'success' })
    expect(await get(users, old)).toMatchObject({ taggingStatus: null })
    await settle()
    expect(await get(users, old)).toMatchObject({ taggingStatus: 'success' })
    expect(await status()).toMatchObject({ left: 0, running: false })
    expect(await jobList()).toEqual([])
  })

  it('leave a fifth of the day to new ones, and stop when told', async () => {
    const users = await twoUsers()
    for (let i = 0; i < 6; i++) await saveNote(users, `Lama ${i}`)
    await turnOn(5)
    await database(env).keepitRunBacklog(true)
    for (let i = 0; i < 6; i++) await runJobs()
    expect(model).toHaveBeenCalledTimes(4)
    expect(await status()).toMatchObject({ used: 4, left: 2, running: true })
    await saveNote(users, 'Baru')
    await runJobs()
    expect(model).toHaveBeenCalledTimes(5)
    expect(await database(env).keepitRunBacklog(false)).toMatchObject({ left: 2, running: false })
    expect(await waiting()).toEqual([])
  })

  it('wait for imported pages, and leave out who turned tagging off', async () => {
    await turnOn()
    serve({ [URL_A]: page('Impor') })
    const users = await twoUsers()
    await saveNote({ app: users.other }, 'Punya orang lain')
    await inDb(sql => { sql.exec('UPDATE kp_bookmarks SET tagging_status = NULL'); sql.exec('DELETE FROM kp_jobs') })
    await users.other.users.updateSettings.mutate({ autoTaggingEnabled: false })
    await database(env).keepitImportBookmarks(users.userId, [{ bookmark: { type: 'link', url: URL_A, source: 'import' }, tags: [], listIds: [] }])
    await inDb(sql => sql.exec("DELETE FROM kp_jobs WHERE kind = 'import'"))
    await database(env).keepitRunBacklog(true)
    await runJobs()
    expect(model).not.toHaveBeenCalled()
    expect(await status()).toMatchObject({ left: 1, running: true })
    await inDb(sql => sql.exec("INSERT INTO kp_jobs (kind, ref, run_at) VALUES ('import', 'next', 0)"))
    await runJobs()
    expect(model).not.toHaveBeenCalled()
    await settle()
    await runJobs()
    expect(model).toHaveBeenCalledTimes(1)
    expect(await status()).toMatchObject({ left: 0 })
  })

  it('are for admins only', async () => {
    const { adminCookie } = await twoUsers()
    const send = (cookie: string | undefined, action: unknown) => call('/api/admin/keepit/ai', { method: 'POST', cookie, body: { action } })
    expect((await call('/api/admin/keepit/ai')).status).toBe(401)
    expect((await send(adminCookie, 'start')).status).toBe(400)
    await turnOn()
    expect((await send(adminCookie, 'ya')).status).toBe(400)
    expect(await (await send(adminCookie, 'start')).json<AiStatus>()).toMatchObject({ enabled: true, running: true })
    expect(await (await call('/api/admin/keepit/ai', { cookie: adminCookie })).json<AiStatus>()).toMatchObject({ perDay: 300, used: 0, unindexed: 0 })
  })
})

describe('summarizing on request', () => {
  it('replaces the summary, for the owner only', async () => {
    await turnOn()
    serve({ [URL_A]: page('Kopi') })
    const users = await twoUsers()
    const { app, other } = users
    const bookmarkId = await saveLink(users, URL_A, { summary: 'Lama' })
    await settle()
    await app.prompts.create.mutate({ text: 'Pakai pantun', appliesTo: 'summary' })
    answer({ summary: 'Ringkasan baru.' })
    expect(await app.bookmarks.summarizeBookmark.mutate({ bookmarkId })).toEqual({ summary: 'Ringkasan baru.' })
    expect(asked(1)).toMatchObject({ wants: ['summary'], system: expect.stringContaining('Pakai pantun') })
    expect(await get(users, bookmarkId)).toMatchObject({ summary: 'Ringkasan baru.', summarizationStatus: 'success', taggingStatus: 'success' })
    expect((await app.bookmarks.searchBookmarks.query({ text: 'baru' })).bookmarks).toHaveLength(1)

    expect(await failure(other.bookmarks.summarizeBookmark.mutate({ bookmarkId }))).toMatchObject({ code: 'NOT_FOUND' })
    // A member of a shared list sees it, and still may not.
    const list = await app.lists.create.mutate({ name: 'Bersama', icon: '📚', type: 'manual' })
    await app.lists.addToList.mutate({ listId: list.id, bookmarkId })
    await inDb(sql => sql.exec("INSERT INTO kp_list_members (list_id, user_id, role, added_at) VALUES (?, ?, 'editor', '2026-01-01')", list.id, users.otherId))
    expect(await failure(other.bookmarks.summarizeBookmark.mutate({ bookmarkId }))).toMatchObject({ code: 'FORBIDDEN' })
    expect(model).toHaveBeenCalledTimes(2)
  })

  it('says when there is nothing to summarize, or no answer', async () => {
    await turnOn()
    const users = await twoUsers()
    const empty = await saveLink(users)
    const bookmarkId = await saveNote(users)
    await settle()
    const summarize = (id: string) => failure(users.app.bookmarks.summarizeBookmark.mutate({ bookmarkId: id }))
    expect(await summarize(empty)).toMatchObject({ code: 'BAD_REQUEST' })
    model.mockRejectedValue(new Error('5007: No such model'))
    expect(await summarize(bookmarkId)).toMatchObject({ code: 'BAD_GATEWAY' })
    expect(await database(env).keepitAiStatus()).toMatchObject({ error: '5007: No such model' })
    model.mockRejectedValue(new Error('3036: used up'))
    expect(await summarize(bookmarkId)).toMatchObject({ code: 'TOO_MANY_REQUESTS' })
    expect(await get(users, bookmarkId)).toMatchObject({ summary: null, taggingStatus: 'success' })
  })
})

describe('rules', () => {
  it('are kept per user', async () => {
    const { app, other } = await twoUsers()
    const rule = await app.prompts.create.mutate({ text: 'Pakai kata baku', appliesTo: 'all_tagging' })
    expect(rule).toEqual({ id: expect.any(String), text: 'Pakai kata baku', appliesTo: 'all_tagging', enabled: true })
    expect(await other.prompts.list.query()).toEqual([])
    expect(await failure(other.prompts.update.mutate({ promptId: rule.id, text: 'x' }))).toMatchObject({ code: 'NOT_FOUND' })
    expect(await failure(other.prompts.delete.mutate({ promptId: rule.id }))).toMatchObject({ code: 'NOT_FOUND' })
    expect(await app.prompts.update.mutate({ promptId: rule.id, appliesTo: 'summary', enabled: false })).toEqual({ ...rule, appliesTo: 'summary', enabled: false })
    for (const input of [{ text: '', appliesTo: 'text' }, { text: 'x'.repeat(501), appliesTo: 'text' }, { text: 'x', appliesTo: 'video' }]) {
      expect(await failure(app.prompts.create.mutate(input))).toMatchObject({ code: 'BAD_REQUEST' })
    }
    for (let i = 0; i < 19; i++) await app.prompts.create.mutate({ text: `Aturan ${i}`, appliesTo: 'text' })
    expect(await failure(app.prompts.create.mutate({ text: 'Satu lagi', appliesTo: 'text' }))).toMatchObject({ code: 'BAD_REQUEST' })
    await app.prompts.delete.mutate({ promptId: rule.id })
    expect(await app.prompts.list.query()).toHaveLength(19)
  })
})
