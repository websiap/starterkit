// Safe, eval-free recursive-descent AST expression evaluator for Flowkit.
// Workers-native replacement for Automatisch's `code` (isolated-vm) app.
import { isPlainObject } from '../contract'
import type { AppDefinition, OperationContext, OperationResult } from './types'

const MAX_EXPR_LENGTH = 2000
const MAX_DEPTH = 32
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

type TokenType =
  | 'number' | 'string' | 'ident' | 'op'
  | '(' | ')' | '[' | ']' | '.' | ',' | '?' | ':' | 'eof'

type Token = { type: TokenType; value: string }

function tokenize(input: string): Token[] {
  if (input.length > MAX_EXPR_LENGTH) {
    throw new Error(`Ekspresi terlalu panjang (maksimal ${MAX_EXPR_LENGTH} karakter).`)
  }
  const tokens: Token[] = []
  let i = 0
  const n = input.length

  while (i < n) {
    const ch = input[i]!
    if (/\s/.test(ch)) { i++; continue }

    // Numbers (integers & decimals)
    if (/[0-9]/.test(ch)) {
      let num = ''
      while (i < n && /[0-9.]/.test(input[i]!)) { num += input[i]!; i++ }
      if (!/^\d+(?:\.\d+)?$/.test(num)) throw new Error(`Angka tidak valid: "${num}".`)
      tokens.push({ type: 'number', value: num })
      continue
    }

    // Strings ('...' or "...")
    if (ch === '"' || ch === "'") {
      const quote = ch
      i++
      let str = ''
      while (i < n && input[i] !== quote) {
        if (input[i] === '\\' && i + 1 < n) {
          const next = input[i + 1]!
          str += next === 'n' ? '\n' : next === 't' ? '\t' : next === 'r' ? '\r' : next
          i += 2
        } else {
          str += input[i]!
          i++
        }
      }
      if (i >= n || input[i] !== quote) throw new Error('String tidak ditutup dengan tanda kutip.')
      i++
      tokens.push({ type: 'string', value: str })
      continue
    }

    // Two-character operators
    const two = input.slice(i, i + 2)
    if (['==', '!=', '<=', '>=', '&&', '||', '??'].includes(two)) {
      tokens.push({ type: 'op', value: two })
      i += 2
      continue
    }

    // Single-character punctuation & operators
    if ('()[].?,:'.includes(ch)) {
      tokens.push({ type: ch as TokenType, value: ch })
      i++
      continue
    }
    if ('+-*/%<>!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch })
      i++
      continue
    }

    // Identifiers & keywords
    if (/[a-zA-Z_$]/.test(ch)) {
      let ident = ''
      while (i < n && /[a-zA-Z0-9_$]/.test(input[i]!)) { ident += input[i]!; i++ }
      tokens.push({ type: 'ident', value: ident })
      continue
    }

    throw new Error(`Karakter tidak dikenal dalam ekspresi: "${ch}".`)
  }
  tokens.push({ type: 'eof', value: '' })
  return tokens
}

const BUILTINS: Record<string, (...args: unknown[]) => unknown> = {
  len: (v) => (typeof v === 'string' || Array.isArray(v) ? v.length : isPlainObject(v) ? Object.keys(v).length : 0),
  lower: (v) => String(v ?? '').toLowerCase(),
  upper: (v) => String(v ?? '').toUpperCase(),
  trim: (v) => String(v ?? '').trim(),
  round: (v, digits = 0) => {
    const f = 10 ** Math.max(0, Math.min(10, Math.floor(Number(digits) || 0)))
    return Math.round(Number(v) * f) / f
  },
  floor: (v) => Math.floor(Number(v)),
  ceil: (v) => Math.ceil(Number(v)),
  abs: (v) => Math.abs(Number(v)),
  min: (...args) => Math.min(...args.map(Number)),
  max: (...args) => Math.max(...args.map(Number)),
  coalesce: (...args) => args.find(a => a !== null && a !== undefined && a !== '') ?? null,
  contains: (haystack, needle) => String(haystack ?? '').toLowerCase().includes(String(needle ?? '').toLowerCase()),
  replace: (s, find, rep = '') => String(s ?? '').split(String(find ?? '')).join(String(rep ?? '')),
  split: (s, sep = ',') => String(s ?? '').split(String(sep ?? ',')),
  join: (arr, sep = ', ') => (Array.isArray(arr) ? arr.map(x => String(x ?? '')).join(String(sep ?? ', ')) : String(arr ?? '')),
  number: (v) => Number(v),
  string: (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)),
  bool: (v) => Boolean(v),
}

function getProperty(target: unknown, key: string): unknown {
  if (FORBIDDEN_KEYS.has(key)) throw new Error(`Akses properti "${key}" tidak diizinkan.`)
  if (target === null || target === undefined) return undefined
  if (Array.isArray(target)) {
    const idx = Number(key)
    return Number.isInteger(idx) && idx >= 0 && idx < target.length ? target[idx] : undefined
  }
  if (typeof target === 'object') {
    return Object.prototype.hasOwnProperty.call(target, key)
      ? (target as Record<string, unknown>)[key]
      : undefined
  }
  return undefined
}

class Parser {
  private pos = 0
  private depth = 0
  constructor(private readonly tokens: Token[], private readonly scope: Record<string, unknown>) {}

  private peek(): Token { return this.tokens[this.pos] ?? { type: 'eof', value: '' } }
  private consume(): Token { return this.tokens[this.pos++] ?? { type: 'eof', value: '' } }
  private matchOp(ops: string[]): string | null {
    const t = this.peek()
    if (t.type === 'op' && ops.includes(t.value)) { this.pos++; return t.value }
    return null
  }
  private enter() {
    if (++this.depth > MAX_DEPTH) throw new Error('Ekspresi terlalu bersarang (maksimal 32 level).')
  }
  private leave() { this.depth-- }

  parse(): unknown {
    const value = this.parseTernary()
    if (this.peek().type !== 'eof') {
      throw new Error(`Token tak terduga: "${this.peek().value}".`)
    }
    return value
  }

  private parseTernary(): unknown {
    this.enter()
    try {
      const cond = this.parseNullish()
      if (this.peek().type === '?') {
        this.consume()
        const whenTrue = this.parseTernary()
        if (this.peek().type !== ':') throw new Error('Operator ternary membutuhkan ":".')
        this.consume()
        const whenFalse = this.parseTernary()
        return cond ? whenTrue : whenFalse
      }
      return cond
    } finally { this.leave() }
  }

  private parseNullish(): unknown {
    let left = this.parseOr()
    while (this.matchOp(['??'])) {
      const right = this.parseOr()
      left = left !== null && left !== undefined ? left : right
    }
    return left
  }

  private parseOr(): unknown {
    let left = this.parseAnd()
    while (this.matchOp(['||'])) {
      const right = this.parseAnd()
      left = left || right
    }
    return left
  }

  private parseAnd(): unknown {
    let left = this.parseEquality()
    while (this.matchOp(['&&'])) {
      const right = this.parseEquality()
      left = left && right
    }
    return left
  }

  private parseEquality(): unknown {
    let left = this.parseComparison()
    let op: string | null
    while ((op = this.matchOp(['==', '!=']))) {
      const right = this.parseComparison()
      left = op === '==' ? left === right : left !== right
    }
    return left
  }

  private parseComparison(): unknown {
    let left = this.parseAdditive()
    let op: string | null
    while ((op = this.matchOp(['<', '<=', '>', '>=']))) {
      const right = this.parseAdditive()
      const a = Number(left)
      const b = Number(right)
      if (op === '<') left = a < b
      else if (op === '<=') left = a <= b
      else if (op === '>') left = a > b
      else left = a >= b
    }
    return left
  }

  private parseAdditive(): unknown {
    let left = this.parseMultiplicative()
    let op: string | null
    while ((op = this.matchOp(['+', '-']))) {
      const right = this.parseMultiplicative()
      if (op === '+') {
        left = typeof left === 'string' || typeof right === 'string'
          ? `${String(left ?? '')}${String(right ?? '')}`
          : Number(left) + Number(right)
      } else {
        left = Number(left) - Number(right)
      }
    }
    return left
  }

  private parseMultiplicative(): unknown {
    let left = this.parseUnary()
    let op: string | null
    while ((op = this.matchOp(['*', '/', '%']))) {
      const right = this.parseUnary()
      const a = Number(left)
      const b = Number(right)
      if ((op === '/' || op === '%') && b === 0) throw new Error('Pembagian dengan nol tidak diizinkan.')
      if (op === '*') left = a * b
      else if (op === '/') left = a / b
      else left = a % b
    }
    return left
  }

  private parseUnary(): unknown {
    const op = this.matchOp(['!', '-', '+'])
    if (op === '!') return !this.parseUnary()
    if (op === '-') return -Number(this.parseUnary())
    if (op === '+') return +Number(this.parseUnary())
    return this.parsePostfix()
  }

  private parsePostfix(): unknown {
    let value = this.parsePrimary()
    while (true) {
      if (this.peek().type === '.') {
        this.consume()
        const prop = this.consume()
        if (prop.type !== 'ident') throw new Error('Nama properti diharapkan setelah ".".')
        value = getProperty(value, prop.value)
      } else if (this.peek().type === '[') {
        this.consume()
        const index = this.parseTernary()
        if (this.peek().type !== ']') throw new Error('Tanda "]" diharapkan.')
        this.consume()
        value = getProperty(value, String(index ?? ''))
      } else {
        break
      }
    }
    return value
  }

  private parsePrimary(): unknown {
    const t = this.peek()
    if (t.type === 'number') { this.consume(); return Number(t.value) }
    if (t.type === 'string') { this.consume(); return t.value }
    if (t.type === '(') {
      this.consume()
      const inner = this.parseTernary()
      if (this.peek().type !== ')') throw new Error('Tanda ")" diharapkan.')
      this.consume()
      return inner
    }
    if (t.type === 'ident') {
      this.consume()
      if (t.value === 'true') return true
      if (t.value === 'false') return false
      if (t.value === 'null') return null
      // Function call: fn(a, b)
      if (this.peek().type === '(') {
        this.consume()
        const fn = BUILTINS[t.value]
        if (!fn) throw new Error(`Fungsi "${t.value}" tidak didukung.`)
        const args: unknown[] = []
        if (this.peek().type !== ')') {
          args.push(this.parseTernary())
          while (this.peek().type === ',') {
            this.consume()
            args.push(this.parseTernary())
          }
        }
        if (this.peek().type !== ')') throw new Error(`Tanda ")" diharapkan untuk fungsi ${t.value}.`)
        this.consume()
        return fn(...args)
      }
      if (FORBIDDEN_KEYS.has(t.value)) throw new Error(`Variabel "${t.value}" tidak diizinkan.`)
      return Object.prototype.hasOwnProperty.call(this.scope, t.value) ? this.scope[t.value] : undefined
    }
    throw new Error(`Ekspresi tidak valid dekat "${t.value || 'akhir'}".`)
  }
}

/** Evaluate a safe arithmetic/logic/string expression against `scope` without `eval()` or `new Function()`. */
export function evaluateExpression(source: string, scope: Record<string, unknown> = {}): unknown {
  const trimmed = source.trim()
  if (!trimmed) throw new Error('Ekspresi wajib diisi.')
  const tokens = tokenize(trimmed)
  return new Parser(tokens, scope).parse()
}

export const expressionApp: AppDefinition = {
  key: 'expression',
  name: 'Expression (Aman)',
  description: 'Evaluasi ekspresi matematika, logika, ternary, dan fungsi teks/angka secara aman tanpa eval().',
  category: 'core',
  requiresConnection: false,
  authFields: [],
  triggers: [],
  actions: [
    {
      key: 'evaluate',
      name: 'Evaluasi Ekspresi',
      description: 'Hitung nilai baru dari variabel masukan memakai operator +, -, *, /, ?:, &&, ||, serta fungsi bawaan (round, upper, lower, trim, len, coalesce, contains, replace, split, join).',
      type: 'action',
      fields: [
        {
          key: 'inputs',
          label: 'Variabel Masukan',
          type: 'key-value',
          defaultValue: {},
          description: 'Definisikan variabel (mis. amount = {{trigger.body.amount}}) untuk dipakai di ekspresi.',
          supportsVariables: true,
        },
        {
          key: 'expression',
          label: 'Ekspresi',
          type: 'text',
          required: true,
          placeholder: 'amount >= 100000 ? round(amount * 0.9) : amount',
          description: 'Mendukung variabel di atas langsung oleh namanya (mis. amount * 1.11 atau upper(trim(nama))).',
        },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const expr = String(ctx.parameters.expression ?? '').trim()
        const rawInputs = isPlainObject(ctx.parameters.inputs) ? ctx.parameters.inputs : {}
        const scope: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(rawInputs)) {
          if (FORBIDDEN_KEYS.has(k)) continue
          // Coerce numeric strings from key-value inputs into numbers when clean
          if (typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v.trim())) {
            scope[k] = Number(v.trim())
          } else if (v === 'true') {
            scope[k] = true
          } else if (v === 'false') {
            scope[k] = false
          } else {
            scope[k] = v
          }
        }
        const result = evaluateExpression(expr, scope)
        return { kind: 'ok', output: { result, inputs: scope } }
      },
    },
  ],
}
