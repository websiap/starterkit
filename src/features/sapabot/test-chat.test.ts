// The chat of Uji Bot, which outlives its page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { currentChat, restart, send, settingsSaved, write } from './app/test-chat'

describe('the chat of Uji Bot', () => {
  let asked: { role: string; content: string }[][] = []
  let answer: () => Promise<Response>
  beforeEach(() => {
    asked = []
    answer = async () => Response.json({ reply: 'Halo, Kak!', tier: 'fast', ms: 10, costUsd: 0, instead: [] })
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => { asked.push(JSON.parse(String(init.body)).messages); return answer() })
    write('')
    restart()
  })
  afterEach(() => vi.unstubAllGlobals())
  const say = (text: string) => { write(text); return send() }

  it('keeps the talk, sends it along, and takes an answer that comes after the page was left', async () => {
    await say('  Halo ')
    await say('Buka jam berapa?')
    expect(asked[1]!.map(message => message.content)).toEqual(['Halo', 'Halo, Kak!', 'Buka jam berapa?'])
    expect(currentChat()).toMatchObject({ draft: '', sending: false, error: null })
    expect(currentChat().turns).toHaveLength(4)
    restart()
    expect(currentChat().turns).toEqual([])
  })

  it('says that the settings changed after the last question, until the next one', async () => {
    settingsSaved()
    expect(currentChat().outdated).toBe(false)
    await say('Halo')
    settingsSaved()
    expect(currentChat().outdated).toBe(true)
    let finish = (_response: Response) => {}
    answer = () => new Promise(resolve => { finish = resolve })
    const waiting = say('Lagi')
    expect(currentChat()).toMatchObject({ outdated: false, sending: true })
    // Saved while the old settings still answer; and nothing is thrown away or asked twice meanwhile.
    settingsSaved()
    restart()
    await send()
    finish(Response.json({ reply: 'Ya', tier: 'fast', ms: 10, costUsd: 0, instead: [] }))
    await waiting
    expect(asked).toHaveLength(2)
    expect(currentChat()).toMatchObject({ outdated: true, sending: false })
    expect(currentChat().turns).toHaveLength(4)
  })

  it('puts a question without an answer back into the box', async () => {
    await say('Halo')
    answer = async () => Response.json({ error: 'Kunci API belum diisi.' }, { status: 400 })
    await say('Buka?')
    expect(currentChat()).toMatchObject({ draft: 'Buka?', error: 'Kunci API belum diisi.', sending: false })
    expect(currentChat().turns).toHaveLength(2)
  })
})
