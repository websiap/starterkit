// The search language (docs/keepit/SPEC.md, "Search language"): free text with qualifiers such as `is:fav`, `#tag`, and
// `-list:"To read"`, joined by spaces, `and`, or `or` (read from left to right, none binds tighter), with parentheses.
// It is parsed while people type, so nothing is an error: what is not a filter (yet) is text.
import { SOURCES, type BookmarkSource } from './contract'

type Unit = 'd' | 'w' | 'm' | 'y'
export type Filter = { negated: boolean } & (
  | { type: 'favourited' | 'archived' | 'tagged' | 'inList' | 'broken' | 'hasNotes' | 'hasHighlights' }
  | { type: 'kind'; kind: 'link' | 'text' | 'asset' }
  | { type: 'tag' | 'list' | 'url' | 'title' | 'feed'; value: string }
  | { type: 'source'; source: BookmarkSource }
  /** Saved at this moment or later. */
  | { type: 'since'; at: Date }
)
export type Condition = Filter | { type: 'and' | 'or'; conditions: Condition[] }
export type Query = { text: string; condition: Condition | null }

const IS: Record<string, Filter> = {
  fav: { type: 'favourited', negated: false }, archived: { type: 'archived', negated: false }, tagged: { type: 'tagged', negated: false },
  inlist: { type: 'inList', negated: false }, broken: { type: 'broken', negated: false },
  link: { type: 'kind', kind: 'link', negated: false }, text: { type: 'kind', kind: 'text', negated: false }, media: { type: 'kind', kind: 'asset', negated: false },
}
const HAS: Record<string, Filter> = { notes: { type: 'hasNotes', negated: false }, highlights: { type: 'hasHighlights', negated: false } }
const DAY = 24 * 60 * 60 * 1000

const valid = (date: Date) => !Number.isNaN(date.getTime()) && date.toISOString().length === 24

function ago(amount: number, unit: Unit, now: Date): Date {
  const date = new Date(now)
  if (unit === 'd' || unit === 'w') date.setUTCDate(date.getUTCDate() - amount * (unit === 'w' ? 7 : 1))
  else if (unit === 'm') date.setUTCMonth(date.getUTCMonth() - amount)
  else date.setUTCFullYear(date.getUTCFullYear() - amount)
  return date
}

/** The filter a qualifier makes, or null when its value means nothing. */
function filterOf(name: string, value: string, now: Date): Filter | null {
  const own = (table: Record<string, Filter>) => (Object.hasOwn(table, value) ? table[value]! : null)
  switch (name) {
    case 'is:': return own(IS)
    case 'has:': return own(HAS)
    case '#': case 'tag:': return { type: 'tag', value, negated: false }
    case 'list:': return { type: 'list', value, negated: false }
    case 'url:': return { type: 'url', value, negated: false }
    case 'title:': return { type: 'title', value, negated: false }
    case 'feed:': return { type: 'feed', value, negated: false }
    case 'source:': {
      const source = SOURCES.find(known => known === value)
      return source ? { type: 'source', source, negated: false } : null
    }
    case 'after:': case 'before:': {
      const day = new Date(value)
      if (!valid(day)) return null
      // `before` includes that whole day: everything not saved since the next one began.
      return name === 'after:' ? { type: 'since', at: day, negated: false } : { type: 'since', at: new Date(day.getTime() + DAY), negated: true }
    }
    case 'age:': {
      const [, direction, amount, unit] = /^([<>])(\d{1,5})([dwmy])$/.exec(value) ?? []
      const at = unit ? ago(Number(amount), unit as Unit, now) : null
      return at && valid(at) ? { type: 'since', at, negated: direction === '>' } : null
    }
    default: return null
  }
}

const SPACE = /\s*/y
const JOIN = /(and|or)(?=\s|$)/iy
const QUALIFIER = /([-!]?)(#|(?:is|has|url|list|after|before|age|feed|title|tag|source):)(?:"([^"]+)"|([^\s()"][^\s()]*))/y
const WORD = /"[^"]*"|[^\s()]+/y

export function parseQuery(input: string, now = new Date()): Query {
  let at = 0
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at
    const match = pattern.exec(input)
    if (match) at = pattern.lastIndex
    return match
  }

  const join = (type: 'and' | 'or', left: Condition | null, right: Condition | null): Condition | null => {
    if (!left || !right) return left ?? right
    const parts = (side: Condition) => ('conditions' in side && side.type === type ? side.conditions : [side])
    return { type, conditions: [...parts(left), ...parts(right)] }
  }

  const one = (): Query => {
    const match = take(QUALIFIER)
    if (match) {
      const [whole, minus, name, quoted, plain] = match
      const filter = filterOf(name!, quoted ?? plain!, now)
      return filter ? { text: '', condition: minus ? { ...filter, negated: !filter.negated } : filter } : { text: whole, condition: null }
    }
    return { text: take(WORD)?.[0] ?? '', condition: null }
  }

  /** Up to the closing parenthesis (`inside`) or the end. A parenthesis without its partner is skipped. */
  const group = (inside: boolean): Query => {
    let result: Query | null = null
    let operator: 'and' | 'or' = 'and'
    for (;;) {
      take(SPACE)
      if (at >= input.length) break
      if (input[at] === ')') {
        at++
        if (inside) break
        continue
      }
      // An operator stands between two things; before the first one it is a word.
      const word = result ? take(JOIN)?.[1] : undefined
      if (word) { operator = word.toLowerCase() as 'and' | 'or'; continue }
      let next: Query
      if (input[at] === '(') { at++; next = group(true) } else next = one()
      result = result
        ? { text: `${result.text} ${next.text}`.trim(), condition: join(operator, result.condition, next.condition) }
        : next
      operator = 'and'
    }
    return result ?? { text: '', condition: null }
  }
  return group(false)
}

export const countFilters = (condition: Condition | null): number =>
  !condition ? 0 : 'conditions' in condition ? condition.conditions.reduce((sum, part) => sum + countFilters(part), 0) : 1
