// What a customer's message gets without AI: a fixed reply, a menu, a human, or a place in the buffer for the AI
// (SPEC 7.3 to 7.5). Pure: the same code answers real messages and the preview.
import { unreadableText, type ChannelId } from '../contract'
import { BACK_LABEL, DEFAULT_HUMAN_TEXT, HOME_LABEL, normalizeText, type AutoOption, type AutoReply, type MatchMode } from './contract'

/** An open menu closes, and "hand over to the AI" ends, after this long. */
const EXPIRES_MS = 30 * 60 * 1000
export const GONE_TEXT = 'Pilihan ini sudah tidak tersedia.'
export const EXPIRED_TEXT = 'Menu tadi sudah tidak aktif. Silakan pilih lagi.'

/** What a conversation remembers between messages. */
export interface AutoState {
  menu: {
    /** The menus that led here; the last one is open. */
    path: number[]
    /** The options as the customer saw them: a typed number counts against these. */
    optionIds: number[]
    /** A reply went out after the menu, so "Kembali" shows this menu and not the one before it. */
    replied: boolean
    expiresAt: number
  } | null
  /** Until then the customer talks to the AI, and only `exact` keywords match. */
  aiUntil: number
}
export const NEW_STATE: AutoState = { menu: null, aiUntil: 0 }

export interface AutoContext {
  /** The entries that are switched on, in checking order. */
  entries: AutoReply[]
  escalationKeywords: string[]
  /** The customer was told a short while ago that the bot reads only text. */
  toldUnreadable?: boolean
  /** False without a key, or when the budget stops the AI. */
  hasAi: boolean
  /** The pause of all of the bot, or of this conversation. */
  paused: boolean
  now: number
}

export interface AutoMessage {
  channel: ChannelId
  text: string
  /** Only text: no audio and no attachment. */
  typed: boolean
  /** The message is only an attachment, without a caption: what it is (`stiker`). */
  unreadable?: string
  /** This message created the conversation. */
  first: boolean
  /** The `ref` of a pressed button. */
  press?: string
}

/** A choice under a text. `ref`: `option:31`, `back:4` or `home:1` (both show that menu). It fits in a button's data. */
export interface AutoRow {
  key: string
  label: string
  ref: string
}

/** One message to the customer. `ref` goes to `sb_messages.auto_ref`: `reply:12`, `menu:4`, `option:31`, `notice`, `human`, `fallback`, `unreadable`. */
export interface AutoSend {
  ref: string
  text: string
  rows: AutoRow[]
}

export interface Decision {
  sends: AutoSend[]
  /** The message waits in the buffer: for the AI, or without one for the fallback of SPEC 7.6. */
  toBuffer: boolean
  /** Open a ticket, pause the conversation, and alert the owner. */
  callHuman: boolean
  /** The choice the customer made, by button, number, or label. */
  choice: { ref: string; label: string } | null
  /** The entry that a keyword of the message found: `reply:12` or `menu:4`. */
  matched: string | null
  state: AutoState
}

/** The message as plain text, with its choices as numbered lines. */
export function numberedText({ text, rows }: Pick<AutoSend, 'text' | 'rows'>): string {
  return rows.length === 0 ? text : `${text}\n\n${rows.map(row => `${row.key}. ${row.label}`).join('\n')}`
}

/** The menus as this conversation sees them: which one is on screen, and how to show one. */
function view(state: AutoState, context: Pick<AutoContext, 'entries' | 'now'>) {
  const { now } = context
  const entries = new Map(context.entries.map(entry => [entry.id, entry]))
  const menuOf = (id: number | undefined) => {
    const entry = id === undefined ? undefined : entries.get(id)
    return entry?.kind === 'menu' ? entry : undefined
  }
  const isAvailable = (option: AutoOption) => option.targetId === null || entries.has(option.targetId)
  const welcome = context.entries.find(entry => entry.isWelcome)

  const saved = state.menu
  /** The menu the customer has on screen, unless it was switched off or deleted. Its number of minutes may be over. */
  const current = menuOf(saved?.path.at(-1))
  const path = saved && current ? saved.path.filter(menuOf) : []
  const isOpen = !!saved && saved.expiresAt > now

  /** Opening a menu that is in the path already goes back to it, so a cycle does not make the path grow. */
  const pathTo = (id: number, from: number[]) => (from.includes(id) ? from.slice(0, from.indexOf(id) + 1) : [...from, id])
  const homeRow = (to: number[]): AutoRow[] => (to.length > 2 ? [{ key: '00', label: HOME_LABEL, ref: `home:${to[0]}` }] : [])

  const showMenu = (to: number[]): Pick<Decision, 'sends' | 'state'> => {
    const menu = menuOf(to.at(-1))!
    const options = menu.options.filter(isAvailable)
    const rows: AutoRow[] = options.map((o, index) => ({ key: String(index + 1), label: o.label, ref: `option:${o.id}` }))
    if (to.length > 1) rows.push({ key: '0', label: BACK_LABEL, ref: `back:${to.at(-2)}` }, ...homeRow(to))
    return {
      sends: [{ ref: `menu:${menu.id}`, text: menu.body, rows }],
      state: { ...state, menu: { path: to, optionIds: options.map(o => o.id), replied: false, expiresAt: now + EXPIRES_MS } },
    }
  }
  return { entries, menuOf, isAvailable, welcome, saved, current, path, isOpen, pathTo, homeRow, showMenu }
}

/**
 * What a customer gets when nobody can answer (SPEC 7.6): the line, if there is one, and then the menu that is open, or
 * else the first-message menu.
 */
export function noAnswer(line: string | null, state: AutoState, context: Pick<AutoContext, 'entries' | 'now'>): Pick<Decision, 'sends' | 'state'> {
  const { welcome, current, path, isOpen, showMenu } = view(state, context)
  const to = current && isOpen ? path : welcome?.kind === 'menu' ? [welcome.id] : null
  const menu = to ? showMenu(to) : { sends: [], state }
  return { ...menu, sends: [...(line ? [{ ref: 'fallback', text: line, rows: [] }] : []), ...menu.sends] }
}

export function decide(message: AutoMessage, state: AutoState, context: AutoContext): Decision {
  const { hasAi, now } = context
  const text = message.typed ? normalizeText(message.text) : ''
  const { entries, menuOf, isAvailable, welcome, saved, current, path, isOpen, pathTo, homeRow, showMenu } = view(state, context)

  const decision = (change: Partial<Decision>): Decision => ({
    sends: [], toBuffer: false, callHuman: false, choice: null, matched: null, state, ...change,
  })

  /** An entry found by keyword, or the first-message entry: a menu starts a new path, a reply leaves the open menu as it is. */
  const showEntry = (entry: AutoReply): Pick<Decision, 'sends' | 'state'> =>
    entry.kind === 'menu'
      ? showMenu([entry.id])
      : {
          sends: [{ ref: `reply:${entry.id}`, text: entry.body, rows: [] }],
          state: { ...state, menu: saved && { ...saved, replied: true } },
        }
  /** A line that explains, and then the menu the customer is in, or else the first-message menu when there is one. */
  const explain = (line: string): Decision => {
    const to = current ? path : welcome?.kind === 'menu' ? [welcome.id] : null
    const menu = to ? showMenu(to) : { sends: [], state: { ...state, menu: null } }
    return decision({ ...menu, sends: [{ ref: 'notice', text: line, rows: [] }, ...menu.sends] })
  }
  const human = (ref: string, line: string): Decision =>
    decision({ sends: [{ ref, text: line, rows: [] }], callHuman: true, state: { ...state, menu: null } })

  const choose = (option: AutoOption, menu: AutoReply): Decision => {
    const ref = `option:${option.id}`
    const choice = { ref, label: option.label }
    if (option.action === 'human') return { ...human(ref, option.body!), choice }
    if (option.action === 'ai') {
      if (!hasAi) return { ...human(ref, DEFAULT_HUMAN_TEXT), choice }
      return decision({ choice, sends: [{ ref, text: option.body!, rows: [] }], state: { menu: null, aiUntil: now + EXPIRES_MS } })
    }
    const target = entries.get(option.targetId!)
    if (!target) return { ...explain(GONE_TEXT), choice }
    const from = path.includes(menu.id) ? pathTo(menu.id, path) : [menu.id]
    if (target.kind === 'menu') return decision({ choice, ...showMenu(pathTo(target.id, from)) })
    const optionIds = saved && menu === current ? saved.optionIds : menu.options.filter(isAvailable).map(o => o.id)
    return decision({
      choice,
      sends: [{
        ref: `reply:${target.id}`, text: target.body,
        rows: [{ key: '0', label: BACK_LABEL, ref: `back:${menu.id}` }, ...homeRow(from)],
      }],
      state: { ...state, menu: { path: from, optionIds, replied: true, expiresAt: now + EXPIRES_MS } },
    })
  }

  // The team has the conversation: nothing is sent, and the open menu closes.
  if (context.paused) return decision({ state: { ...state, menu: null } })

  // A button says exactly what was meant, so it works at any age.
  if (message.press !== undefined) {
    const [type, id] = message.press.split(':')
    if (type === 'back' || type === 'home') {
      const choice = { ref: message.press, label: type === 'back' ? BACK_LABEL : HOME_LABEL }
      const menu = menuOf(Number(id))
      if (!menu) return { ...explain(GONE_TEXT), choice }
      return decision({ choice, ...showMenu(path.includes(menu.id) ? pathTo(menu.id, path) : [menu.id]) })
    }
    const menu = context.entries.find(entry => entry.options.some(o => message.press === `option:${o.id}`))
    const option = menu?.options.find(o => message.press === `option:${o.id}`)
    return menu && option ? choose(option, menu) : explain(GONE_TEXT)
  }

  // Nothing to match, and nothing for the AI to answer. A new customer gets the usual welcome.
  if (message.unreadable) {
    if (message.first && welcome) return decision(showEntry(welcome))
    return decision({ sends: context.toldUnreadable ? [] : [{ ref: 'unreadable', text: unreadableText(message.unreadable), rows: [] }] })
  }

  // A choice from the menu on screen, by number or by label.
  if (saved && text) {
    const isBack = text === '0' || text === '00'
    const shownId = /^[1-9]$/.test(text) ? saved.optionIds[Number(text) - 1] : undefined
    const isNumber = isBack || shownId !== undefined
    if (isNumber && (isOpen || !saved.replied)) {
      if (!current) return explain(GONE_TEXT)
      if (!isOpen) return explain(EXPIRED_TEXT)
    }
    if (current && isOpen) {
      const isHome = text === '00' || text === normalizeText(HOME_LABEL)
      if (isHome || text === '0' || text === normalizeText(BACK_LABEL)) {
        const to = isHome ? path.slice(0, 1) : saved.replied || path.length === 1 ? path : path.slice(0, -1)
        const choice = isHome ? { ref: `home:${to[0]}`, label: HOME_LABEL } : { ref: `back:${to.at(-1)}`, label: BACK_LABEL }
        return decision({ choice, ...showMenu(to) })
      }
      if (shownId !== undefined) {
        const option = current.options.find(o => o.id === shownId)
        return option ? choose(option, current) : explain(GONE_TEXT)
      }
      const option = current.options.find(o => normalizeText(o.label) === text && (isAvailable(o) || saved.optionIds.includes(o.id)))
      if (option) return choose(option, current)
    }
  }

  const escalations = asksForPerson(text, context.escalationKeywords)
  if (text) {
    const found = findByKeyword(context.entries, text, { escalations, onlyExact: state.aiUntil > now })
    if (found) return decision({ ...showEntry(found), matched: `${found.kind}:${found.id}` })
    if (escalations.length > 0 && !hasAi) return human('human', DEFAULT_HUMAN_TEXT)
  }

  const isStart = message.channel === 'telegram' && /^\/start(?:\s|$)/i.test(message.text.trim())
  if (message.typed && welcome && escalations.length === 0 && (message.first || isStart)) {
    // The menu goes out at once; a question in the same message is answered as well. The menu stays open until then.
    return decision({ ...showEntry(welcome), toBuffer: !isStart && !isGreeting(text) })
  }

  // The AI may ask something back, and a "2" then answers that. Without AI nobody asks, so the menu stays open.
  return decision({ toBuffer: true, state: hasAi ? { ...state, menu: null } : state })
}

const hasWords = (text: string, words: string) => ` ${text} `.includes(` ${words} `)

/**
 * Not the person that an escalation keyword means: "gratis biaya admin dong" is about a fee, and "saya bicara sama orang
 * tua dulu" about someone at home.
 */
const NOT_STAFF = /(?<=^| )(?:(?:biaya|ongkos|tarif|fee|uang|potongan|pajak) admin|admin (?:fee|bank)|orang (?:tua|tuaku|tuanya|rumah|rumahku|lain|kantor|kantorku|dalam|kampung|yang|itu|ini))(?= |$)/g

/** The escalation keywords, normalized, that a normalized message contains. */
export function asksForPerson(text: string, keywords: string[]): string[] {
  const cleaned = text.replace(NOT_STAFF, '|')
  return keywords.map(normalizeText).filter(word => word && hasWords(word.search(NOT_STAFF) < 0 ? cleaned : text, word))
}

/** Whether a normalized message matches a normalized keyword. */
export function matchesKeyword(text: string, keyword: string, mode: MatchMode): boolean {
  if (mode === 'exact') return text === keyword
  return mode === 'word' ? hasWords(text, keyword) : text.includes(keyword)
}

/**
 * The first entry with a keyword that matches. A message with an escalation keyword is matched only by keywords that
 * hold that word themselves: staff then answered it on purpose.
 */
function findByKeyword(entries: AutoReply[], text: string, { escalations, onlyExact }: { escalations: string[]; onlyExact: boolean }) {
  return entries.find(entry =>
    (!onlyExact || entry.matchMode === 'exact') &&
    entry.keywords.some(keyword =>
      matchesKeyword(text, keyword, entry.matchMode) &&
      (escalations.length === 0 || escalations.some(word => hasWords(keyword, word))),
    ),
  )
}

/** "haloo" and "hallo" are "halo": repeated letters count once. */
const squeeze = (word: string) => word.replace(/(\p{L})\1+/gu, '$1')

/** The words that a message with nothing but a greeting is made of, with the ways to address someone. */
const GREETING_WORDS = new Set(
  `halo hai hi hei hey hello permisi punten misi salam selamat pagi siang sore malam met good morning afternoon evening
   assalamualaikum assalamu assalam alaikum alaykum wr wb warahmatullahi wabarakatuh tes test ping p
   kak kakak ka min admin gan sis bang mas mbak pak bapak bu ibu semua ya`
    .split(/\s+/).map(squeeze),
)

/** Whether a normalized message only greets. One without letters and digits (a waving hand) does too. */
export function isGreeting(text: string): boolean {
  return text === '' || text.split(' ').every(word => GREETING_WORDS.has(squeeze(word)))
}
