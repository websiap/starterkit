// Phase 1 built-in core apps (7 apps, zero external credentials required):
// webhook, scheduler, http, filter, formatter, delay, datastore.
import { isPlainObject, type JsonValue } from '../contract'
import { SCHEDULE_TIMEZONE_OPTIONS, scheduleTimezoneOffsetMs } from '../schedule'
import { assertSafeUrl } from './ssrf'
import type { AppDefinition, OperationContext, OperationResult } from './types'

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000
const MAX_DELAY_MS = 30 * DAY_MS

/* =========================================================================
 * Scheduler timing calculation
 * ========================================================================= */

export function computeNextScheduleAt(
  actionKey: string,
  params: Record<string, unknown>,
  now: number,
  minScheduleMinutes = 5,
): number {
  const clampMin = Math.max(1, Math.floor(minScheduleMinutes))
  if (actionKey === 'everyNMinutes') {
    const raw = Number(params.minutes ?? clampMin)
    const minutes = Math.max(clampMin, Math.min(1440, Number.isFinite(raw) ? Math.floor(raw) : clampMin))
    return now + minutes * MINUTE_MS
  }
  if (actionKey === 'everyHour') {
    const minute = Math.max(0, Math.min(59, Math.floor(Number(params.minute ?? 0) || 0)))
    const next = new Date(now)
    next.setUTCSeconds(0, 0)
    next.setUTCMinutes(minute)
    if (next.getTime() <= now) next.setUTCHours(next.getUTCHours() + 1)
    return next.getTime()
  }
  if (actionKey === 'everyDay') {
    const hour = Math.max(0, Math.min(23, Math.floor(Number(params.hour ?? 0) || 0)))
    const minute = Math.max(0, Math.min(59, Math.floor(Number(params.minute ?? 0) || 0)))
    const offsetMs = scheduleTimezoneOffsetMs(params.timezone)
    const shiftedNow = now + offsetMs
    const next = new Date(shiftedNow)
    next.setUTCHours(hour, minute, 0, 0)
    if (next.getTime() <= shiftedNow) next.setUTCDate(next.getUTCDate() + 1)
    return next.getTime() - offsetMs
  }
  if (actionKey === 'everyWeek') {
    const dayOfWeek = Math.max(0, Math.min(6, Math.floor(Number(params.dayOfWeek ?? 1) || 0))) // 0 = Sun
    const hour = Math.max(0, Math.min(23, Math.floor(Number(params.hour ?? 0) || 0)))
    const minute = Math.max(0, Math.min(59, Math.floor(Number(params.minute ?? 0) || 0)))
    const offsetMs = scheduleTimezoneOffsetMs(params.timezone)
    const shiftedNow = now + offsetMs
    const next = new Date(shiftedNow)
    next.setUTCHours(hour, minute, 0, 0)
    const diffDays = (dayOfWeek - next.getUTCDay() + 7) % 7
    next.setUTCDate(next.getUTCDate() + diffDays)
    if (next.getTime() <= shiftedNow) next.setUTCDate(next.getUTCDate() + 7)
    return next.getTime() - offsetMs
  }
  return now + clampMin * MINUTE_MS
}

/* =========================================================================
 * 1. Webhook
 * ========================================================================= */

const webhookApp: AppDefinition = {
  key: 'webhook',
  name: 'Webhook',
  description: 'Terima HTTP webhook masuk dan balas respons kustom (mode sinkron).',
  category: 'core',
  requiresConnection: false,
  authFields: [],
  triggers: [
    {
      key: 'catchRawWebhook',
      name: 'Catch Raw Webhook',
      description: 'Memicu alur saat URL webhook menerima request HTTP.',
      type: 'trigger',
      triggerMode: 'webhook',
      fields: [
        {
          key: 'workSynchronously',
          label: 'Tunggu alur selesai (Sinkron)',
          type: 'boolean',
          defaultValue: false,
          description: 'Jika aktif, pemanggil menunggu hingga langkah Respond With selesai.',
        },
        {
          key: 'verifyMode',
          label: 'Verifikasi Rahasia',
          type: 'select',
          defaultValue: 'none',
          options: [
            { label: 'Tanpa verifikasi tambahan', value: 'none' },
            { label: 'Header secret statis', value: 'header' },
            { label: 'Signature HMAC-SHA256', value: 'hmac-sha256' },
          ],
        },
        {
          key: 'verifyHeader',
          label: 'Nama Header Verifikasi',
          type: 'string',
          placeholder: 'x-webhook-secret',
          defaultValue: 'x-webhook-secret',
        },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const req = ctx.request ?? { method: 'POST', headers: {}, query: {}, body: {}, rawBody: '' }
        return {
          kind: 'ok',
          output: {
            method: req.method,
            headers: req.headers,
            query: req.query,
            body: req.body,
          },
        }
      },
    },
  ],
  actions: [
    {
      key: 'respondWith',
      name: 'Respond With',
      description: 'Kirim respons HTTP kustom ke pemanggil webhook (mode sinkron).',
      type: 'action',
      fields: [
        { key: 'statusCode', label: 'Status Code', type: 'number', defaultValue: 200, supportsVariables: true },
        { key: 'headers', label: 'Headers', type: 'key-value', defaultValue: {}, supportsVariables: true },
        { key: 'body', label: 'Body', type: 'json', defaultValue: { ok: true }, supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const rawCode = Number(ctx.parameters.statusCode ?? 200)
        const statusCode = Number.isInteger(rawCode) && rawCode >= 100 && rawCode <= 599 ? rawCode : 200
        const headers: Record<string, string> = {}
        if (isPlainObject(ctx.parameters.headers)) {
          for (const [k, v] of Object.entries(ctx.parameters.headers)) {
            if (v !== undefined && v !== null) headers[k] = String(v)
          }
        }
        const body = (ctx.parameters.body ?? { ok: true }) as JsonValue
        return {
          kind: 'respond',
          response: { statusCode, headers, body },
          output: { statusCode, headers, body },
        }
      },
    },
  ],
}

/* =========================================================================
 * 2. Scheduler
 * ========================================================================= */

function scheduleTriggerRun(actionKey: string): (ctx: OperationContext) => Promise<OperationResult> {
  return async (ctx) => {
    const dt = new Date(ctx.now)
    return {
      kind: 'ok',
      output: {
        schedule: actionKey,
        timestamp: ctx.now,
        iso: dt.toISOString(),
        utcDate: dt.toISOString().slice(0, 10),
        utcHour: dt.getUTCHours(),
        utcMinute: dt.getUTCMinutes(),
      },
    }
  }
}

const schedulerApp: AppDefinition = {
  key: 'scheduler',
  name: 'Scheduler',
  description: 'Jalankan alur secara berkala menggunakan jadwal otomatis.',
  category: 'core',
  requiresConnection: false,
  authFields: [],
  triggers: [
    {
      key: 'everyNMinutes',
      name: 'Setiap N Menit',
      description: 'Menjalankan alur berulang setiap beberapa menit (minimal 5 menit di default).',
      type: 'trigger',
      triggerMode: 'schedule',
      fields: [{ key: 'minutes', label: 'Interval (menit)', type: 'number', required: true, defaultValue: 15 }],
      run: scheduleTriggerRun('everyNMinutes'),
    },
    {
      key: 'everyHour',
      name: 'Setiap Jam',
      description: 'Menjalankan alur satu kali setiap jam pada menit tertentu.',
      type: 'trigger',
      triggerMode: 'schedule',
      fields: [{ key: 'minute', label: 'Menit (0–59)', type: 'number', required: true, defaultValue: 0 }],
      run: scheduleTriggerRun('everyHour'),
    },
    {
      key: 'everyDay',
      name: 'Setiap Hari',
      description: 'Menjalankan alur setiap hari pada jam & menit tertentu sesuai zona waktu.',
      type: 'trigger',
      triggerMode: 'schedule',
      fields: [
        {
          key: 'timezone',
          label: 'Zona Waktu',
          type: 'select',
          required: true,
          defaultValue: 'WIB',
          description: 'Jadwal lama tanpa zona waktu tetap berjalan dalam UTC sampai diubah.',
          options: [...SCHEDULE_TIMEZONE_OPTIONS],
        },
        { key: 'hour', label: 'Jam (0–23)', type: 'number', required: true, defaultValue: 7 },
        { key: 'minute', label: 'Menit (0–59)', type: 'number', required: true, defaultValue: 0 },
      ],
      run: scheduleTriggerRun('everyDay'),
    },
    {
      key: 'everyWeek',
      name: 'Setiap Minggu',
      description: 'Menjalankan alur setiap minggu pada hari dan jam tertentu sesuai zona waktu.',
      type: 'trigger',
      triggerMode: 'schedule',
      fields: [
        {
          key: 'dayOfWeek',
          label: 'Hari',
          type: 'select',
          required: true,
          defaultValue: 1,
          options: [
            { label: 'Minggu', value: 0 },
            { label: 'Senin', value: 1 },
            { label: 'Selasa', value: 2 },
            { label: 'Rabu', value: 3 },
            { label: 'Kamis', value: 4 },
            { label: 'Jumat', value: 5 },
            { label: 'Sabtu', value: 6 },
          ],
        },
        {
          key: 'timezone',
          label: 'Zona Waktu',
          type: 'select',
          required: true,
          defaultValue: 'WIB',
          description: 'Jadwal lama tanpa zona waktu tetap berjalan dalam UTC sampai diubah.',
          options: [...SCHEDULE_TIMEZONE_OPTIONS],
        },
        { key: 'hour', label: 'Jam (0–23)', type: 'number', required: true, defaultValue: 7 },
        { key: 'minute', label: 'Menit (0–59)', type: 'number', required: true, defaultValue: 0 },
      ],
      run: scheduleTriggerRun('everyWeek'),
    },
  ],
  actions: [],
}

/* =========================================================================
 * 3. HTTP Request
 * ========================================================================= */

const ALLOWED_HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'])

const httpApp: AppDefinition = {
  key: 'http',
  name: 'HTTP Request',
  description: 'Kirim panggilan HTTP/REST ke layanan eksternal dengan perlindungan SSRF.',
  category: 'core',
  requiresConnection: false,
  authFields: [],
  triggers: [],
  actions: [
    {
      key: 'customRequest',
      name: 'Custom Request',
      description: 'Lakukan HTTP request ke endpoint eksternal dan baca responsnya.',
      type: 'action',
      fields: [
        {
          key: 'method',
          label: 'Method',
          type: 'select',
          required: true,
          defaultValue: 'GET',
          options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map(m => ({ label: m, value: m })),
        },
        { key: 'url', label: 'URL', type: 'string', required: true, placeholder: 'https://api.example.com/v1/items', supportsVariables: true },
        { key: 'query', label: 'Query Params', type: 'key-value', defaultValue: {}, supportsVariables: true },
        { key: 'headers', label: 'Headers', type: 'key-value', defaultValue: {}, supportsVariables: true },
        {
          key: 'bodyType',
          label: 'Tipe Body',
          type: 'select',
          defaultValue: 'json',
          options: [
            { label: 'Tanpa body', value: 'none' },
            { label: 'JSON', value: 'json' },
            { label: 'Form URL-Encoded', value: 'form' },
            { label: 'Raw Text', value: 'raw' },
          ],
        },
        { key: 'body', label: 'Body', type: 'json', supportsVariables: true },
        {
          key: 'authType',
          label: 'Autentikasi',
          type: 'select',
          defaultValue: 'none',
          options: [
            { label: 'Tanpa autentikasi', value: 'none' },
            { label: 'Bearer Token', value: 'bearer' },
            { label: 'Basic Auth', value: 'basic' },
          ],
        },
        { key: 'authToken', label: 'Bearer Token', type: 'string', supportsVariables: true },
        { key: 'authUser', label: 'Basic Username', type: 'string', supportsVariables: true },
        { key: 'authPass', label: 'Basic Password', type: 'string', supportsVariables: true },
        { key: 'failOnErrorStatus', label: 'Gagal jika status >= 400', type: 'boolean', defaultValue: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const method = String(ctx.parameters.method ?? 'GET').toUpperCase()
        if (!ALLOWED_HTTP_METHODS.has(method)) throw new Error(`HTTP method "${method}" tidak didukung.`)

        const url = assertSafeUrl(ctx.parameters.url)
        if (isPlainObject(ctx.parameters.query)) {
          for (const [k, v] of Object.entries(ctx.parameters.query)) {
            if (v !== undefined && v !== null) url.searchParams.set(k, String(v))
          }
        }

        const headers = new Headers()
        if (isPlainObject(ctx.parameters.headers)) {
          for (const [k, v] of Object.entries(ctx.parameters.headers)) {
            if (v !== undefined && v !== null) headers.set(k, String(v))
          }
        }

        const authType = String(ctx.parameters.authType ?? 'none')
        if (authType === 'bearer' && ctx.parameters.authToken) {
          headers.set('Authorization', `Bearer ${String(ctx.parameters.authToken)}`)
        } else if (authType === 'basic') {
          const user = String(ctx.parameters.authUser ?? '')
          const pass = String(ctx.parameters.authPass ?? '')
          headers.set('Authorization', `Basic ${btoa(`${user}:${pass}`)}`)
        }

        let body: string | undefined
        const bodyType = String(ctx.parameters.bodyType ?? 'none')
        if (method !== 'GET' && method !== 'HEAD' && bodyType !== 'none' && ctx.parameters.body !== undefined) {
          if (bodyType === 'json') {
            if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
            body = typeof ctx.parameters.body === 'string' ? ctx.parameters.body : JSON.stringify(ctx.parameters.body)
          } else if (bodyType === 'form' && isPlainObject(ctx.parameters.body)) {
            if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/x-www-form-urlencoded')
            const form = new URLSearchParams()
            for (const [k, v] of Object.entries(ctx.parameters.body)) {
              if (v !== undefined && v !== null) form.set(k, String(v))
            }
            body = form.toString()
          } else {
            body = typeof ctx.parameters.body === 'string' ? ctx.parameters.body : JSON.stringify(ctx.parameters.body)
          }
        }

        const response = await ctx.fetch(url.toString(), {
          method,
          headers,
          body,
          redirect: 'manual',
          signal: AbortSignal.timeout(ctx.httpTimeoutMs),
        })

        // Guard redirects against SSRF before following? For MVP, do not auto-follow unsafe redirects.
        const respHeaders: Record<string, string> = {}
        response.headers.forEach((v, k) => { respHeaders[k] = v })

        const text = await response.text()
        let parsedBody: unknown = text
        const contentType = response.headers.get('content-type') ?? ''
        if (contentType.includes('application/json') && text) {
          try { parsedBody = JSON.parse(text) } catch { parsedBody = text }
        }

        const output = {
          status: response.status,
          ok: response.ok,
          headers: respHeaders,
          body: parsedBody,
        }

        const failOnError = ctx.parameters.failOnErrorStatus !== false
        if (failOnError && response.status >= 400) {
          throw new Error(`HTTP ${response.status}: ${typeof parsedBody === 'string' ? parsedBody.slice(0, 200) : JSON.stringify(parsedBody).slice(0, 200)}`)
        }

        return { kind: 'ok', output }
      },
    },
  ],
}

/* =========================================================================
 * 4. Filter
 * ========================================================================= */

type FilterRule = { left: unknown; operator: string; right?: unknown }

function evalRule(rule: FilterRule): boolean {
  const left = rule.left
  const right = rule.right
  const leftStr = left === null || left === undefined ? '' : String(left)
  const rightStr = right === null || right === undefined ? '' : String(right)
  switch (rule.operator) {
    case 'equals':
      return left === right || leftStr === rightStr
    case 'notEquals':
      return !(left === right || leftStr === rightStr)
    case 'contains':
      return leftStr.toLowerCase().includes(rightStr.toLowerCase())
    case 'notContains':
      return !leftStr.toLowerCase().includes(rightStr.toLowerCase())
    case 'startsWith':
      return leftStr.toLowerCase().startsWith(rightStr.toLowerCase())
    case 'endsWith':
      return leftStr.toLowerCase().endsWith(rightStr.toLowerCase())
    case 'gt':
      return Number(left) > Number(right)
    case 'gte':
      return Number(left) >= Number(right)
    case 'lt':
      return Number(left) < Number(right)
    case 'lte':
      return Number(left) <= Number(right)
    case 'exists':
      return left !== null && left !== undefined && leftStr !== ''
    case 'isEmpty':
      return left === null || left === undefined || leftStr === '' || (Array.isArray(left) && left.length === 0)
    case 'regex': {
      if (rightStr.length > 200) throw new Error('Pola regex terlalu panjang (maksimal 200 karakter).')
      const re = new RegExp(rightStr)
      return re.test(leftStr)
    }
    default:
      throw new Error(`Operator filter "${rule.operator}" tidak dikenal.`)
  }
}

const filterApp: AppDefinition = {
  key: 'filter',
  name: 'Filter',
  description: 'Lanjutkan eksekusi alur hanya jika kondisi terpenuhi.',
  category: 'core',
  requiresConnection: false,
  authFields: [],
  triggers: [],
  actions: [
    {
      key: 'continueIf',
      name: 'Lanjutkan Jika Cocok',
      description: 'Hentikan alur bila kondisi AND/OR tidak terpenuhi.',
      type: 'action',
      fields: [
        {
          key: 'combinator',
          label: 'Logika',
          type: 'select',
          defaultValue: 'and',
          options: [
            { label: 'Semua kondisi cocok (AND)', value: 'and' },
            { label: 'Salah satu cocok (OR)', value: 'or' },
          ],
        },
        { key: 'rules', label: 'Aturan', type: 'filter-rules', required: true, defaultValue: [], supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const combinator = ctx.parameters.combinator === 'or' ? 'or' : 'and'
        const rules = Array.isArray(ctx.parameters.rules) ? (ctx.parameters.rules as FilterRule[]) : []
        const results = rules.map(r => evalRule(r))
        const matched = rules.length === 0
          ? true
          : combinator === 'and'
            ? results.every(Boolean)
            : results.some(Boolean)
        const output = { matched, combinator, evaluated: results.length }
        return matched ? { kind: 'ok', output } : { kind: 'filtered', output }
      },
    },
  ],
}

/* =========================================================================
 * 5. Formatter
 * ========================================================================= */

const formatterApp: AppDefinition = {
  key: 'formatter',
  name: 'Formatter',
  description: 'Ubah format teks, angka, tanggal/waktu, dan JSON tanpa perlu kode kustom.',
  category: 'core',
  requiresConnection: false,
  authFields: [],
  triggers: [],
  actions: [
    {
      key: 'text',
      name: 'Format Teks',
      description: 'Manipulasi string: lowercase, uppercase, trim, replace, split, base64, regex extract.',
      type: 'action',
      fields: [
        {
          key: 'transform',
          label: 'Transformasi',
          type: 'select',
          required: true,
          defaultValue: 'trim',
          options: [
            { label: 'Lowercase', value: 'lowercase' },
            { label: 'Uppercase', value: 'uppercase' },
            { label: 'Capitalize', value: 'capitalize' },
            { label: 'Trim whitespace', value: 'trim' },
            { label: 'Replace', value: 'replace' },
            { label: 'Split', value: 'split' },
            { label: 'Base64 Encode', value: 'base64Encode' },
            { label: 'Base64 Decode', value: 'base64Decode' },
            { label: 'URL Encode', value: 'urlEncode' },
            { label: 'Extract Email', value: 'extractEmail' },
            { label: 'Extract Number', value: 'extractNumber' },
            { label: 'Default Value', value: 'defaultValue' },
            { label: 'Slugify', value: 'slugify' },
          ],
        },
        { key: 'input', label: 'Input', type: 'string', supportsVariables: true },
        { key: 'find', label: 'Cari / Separator', type: 'string', supportsVariables: true },
        { key: 'replaceWith', label: 'Pengganti / Default', type: 'string', supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const transform = String(ctx.parameters.transform ?? 'trim')
        const raw = ctx.parameters.input
        const input = raw === null || raw === undefined ? '' : String(raw)
        let result: unknown
        switch (transform) {
          case 'lowercase': result = input.toLowerCase(); break
          case 'uppercase': result = input.toUpperCase(); break
          case 'capitalize': result = input.replace(/\b\w/g, c => c.toUpperCase()); break
          case 'trim': result = input.trim(); break
          case 'replace': result = input.split(String(ctx.parameters.find ?? '')).join(String(ctx.parameters.replaceWith ?? '')); break
          case 'split': result = input.split(String(ctx.parameters.find ?? ',')); break
          case 'base64Encode': result = btoa(unescape(encodeURIComponent(input))); break
          case 'base64Decode': result = decodeURIComponent(escape(atob(input))); break
          case 'urlEncode': result = encodeURIComponent(input); break
          case 'extractEmail': result = input.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null; break
          case 'extractNumber': result = input.match(/-?\d+(?:\.\d+)?/)?.[0] ?? null; break
          case 'defaultValue': result = input.trim() ? input : String(ctx.parameters.replaceWith ?? ''); break
          case 'slugify': result = input.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); break
          default: throw new Error(`Transformasi teks "${transform}" tidak dikenal.`)
        }
        return { kind: 'ok', output: { result } }
      },
    },
    {
      key: 'number',
      name: 'Format & Hitung Angka',
      description: 'Operasi matematika, pembulatan, format angka lokal, dan angka acak.',
      type: 'action',
      fields: [
        {
          key: 'operation',
          label: 'Operasi',
          type: 'select',
          required: true,
          defaultValue: 'format',
          options: [
            { label: 'Tambah', value: 'add' },
            { label: 'Kurang', value: 'subtract' },
            { label: 'Kali', value: 'multiply' },
            { label: 'Bagi', value: 'divide' },
            { label: 'Bulatkan', value: 'round' },
            { label: 'Format Lokal', value: 'format' },
            { label: 'Angka Acak', value: 'random' },
          ],
        },
        { key: 'a', label: 'Angka A / Min', type: 'number', supportsVariables: true },
        { key: 'b', label: 'Angka B / Max / Desimal', type: 'number', supportsVariables: true },
        { key: 'locale', label: 'Locale', type: 'string', defaultValue: 'id-ID' },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const op = String(ctx.parameters.operation ?? 'format')
        const a = Number(ctx.parameters.a ?? 0)
        const b = Number(ctx.parameters.b ?? 0)
        let result: unknown
        switch (op) {
          case 'add': result = a + b; break
          case 'subtract': result = a - b; break
          case 'multiply': result = a * b; break
          case 'divide':
            if (b === 0) throw new Error('Pembagian dengan nol tidak diizinkan.')
            result = a / b
            break
          case 'round': {
            const digits = Math.max(0, Math.min(10, Math.floor(b)))
            const factor = 10 ** digits
            result = Math.round(a * factor) / factor
            break
          }
          case 'format': {
            const locale = String(ctx.parameters.locale ?? 'id-ID')
            result = new Intl.NumberFormat(locale).format(a)
            break
          }
          case 'random': {
            const min = Math.min(a, b)
            const max = Math.max(a, b)
            const buf = new Uint32Array(1)
            crypto.getRandomValues(buf)
            result = min + (buf[0]! % Math.max(1, Math.floor(max - min + 1)))
            break
          }
          default: throw new Error(`Operasi angka "${op}" tidak dikenal.`)
        }
        return { kind: 'ok', output: { result } }
      },
    },
    {
      key: 'dateTime',
      name: 'Tanggal & Waktu',
      description: 'Ambil waktu sekarang, format zona waktu, atau geser tanggal.',
      type: 'action',
      fields: [
        {
          key: 'operation',
          label: 'Operasi',
          type: 'select',
          required: true,
          defaultValue: 'now',
          options: [
            { label: 'Waktu Sekarang', value: 'now' },
            { label: 'Format Zona Waktu', value: 'format' },
            { label: 'Tambah Menit', value: 'addMinutes' },
            { label: 'Tambah Jam', value: 'addHours' },
            { label: 'Tambah Hari', value: 'addDays' },
          ],
        },
        { key: 'input', label: 'Tanggal Input (ISO/ms)', type: 'string', supportsVariables: true },
        { key: 'amount', label: 'Jumlah Tambahan', type: 'number', defaultValue: 0, supportsVariables: true },
        { key: 'timeZone', label: 'Zona Waktu', type: 'string', defaultValue: 'Asia/Jakarta' },
        { key: 'locale', label: 'Locale', type: 'string', defaultValue: 'id-ID' },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const op = String(ctx.parameters.operation ?? 'now')
        const raw = ctx.parameters.input
        const baseMs = raw === undefined || raw === null || raw === ''
          ? ctx.now
          : typeof raw === 'number'
            ? raw
            : Date.parse(String(raw))
        if (!Number.isFinite(baseMs)) throw new Error('Format tanggal input tidak valid.')

        const amount = Number(ctx.parameters.amount ?? 0)
        let targetMs = baseMs
        if (op === 'addMinutes') targetMs += amount * MINUTE_MS
        else if (op === 'addHours') targetMs += amount * HOUR_MS
        else if (op === 'addDays') targetMs += amount * DAY_MS

        const date = new Date(targetMs)
        const timeZone = String(ctx.parameters.timeZone ?? 'Asia/Jakarta')
        const locale = String(ctx.parameters.locale ?? 'id-ID')
        const formatted = new Intl.DateTimeFormat(locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone,
        }).format(date)

        return {
          kind: 'ok',
          output: {
            iso: date.toISOString(),
            timestampMs: targetMs,
            timestampSeconds: Math.floor(targetMs / 1000),
            formatted,
          },
        }
      },
    },
    {
      key: 'json',
      name: 'JSON',
      description: 'Parse string JSON, ubah objek menjadi string, atau ambil field tertentu.',
      type: 'action',
      fields: [
        {
          key: 'operation',
          label: 'Operasi',
          type: 'select',
          required: true,
          defaultValue: 'parse',
          options: [
            { label: 'Parse JSON', value: 'parse' },
            { label: 'Stringify JSON', value: 'stringify' },
            { label: 'Pick Keys', value: 'pick' },
          ],
        },
        { key: 'input', label: 'Input', type: 'json', supportsVariables: true },
        { key: 'keys', label: 'Daftar Key (pisahkan koma)', type: 'string', placeholder: 'id,name,email' },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const op = String(ctx.parameters.operation ?? 'parse')
        const input = ctx.parameters.input
        if (op === 'parse') {
          const result = typeof input === 'string' ? JSON.parse(input) : input
          return { kind: 'ok', output: { result } }
        }
        if (op === 'stringify') {
          return { kind: 'ok', output: { result: JSON.stringify(input) } }
        }
        if (op === 'pick') {
          if (!isPlainObject(input)) throw new Error('Input untuk operasi pick harus berupa objek JSON.')
          const keys = String(ctx.parameters.keys ?? '').split(',').map(k => k.trim()).filter(Boolean)
          const result: Record<string, unknown> = {}
          for (const k of keys) {
            if (Object.prototype.hasOwnProperty.call(input, k)) result[k] = input[k]
          }
          return { kind: 'ok', output: { result } }
        }
        throw new Error(`Operasi JSON "${op}" tidak dikenal.`)
      },
    },
  ],
}

/* =========================================================================
 * 6. Delay
 * ========================================================================= */

const delayApp: AppDefinition = {
  key: 'delay',
  name: 'Delay',
  description: 'Jeda alur selama durasi tertentu atau sampai waktu tertentu tanpa menahan Worker.',
  category: 'core',
  requiresConnection: false,
  authFields: [],
  triggers: [],
  actions: [
    {
      key: 'delayFor',
      name: 'Tunda Selama',
      description: 'Lanjutkan langkah berikutnya setelah durasi tertentu.',
      type: 'action',
      fields: [
        { key: 'amount', label: 'Durasi', type: 'number', required: true, defaultValue: 5, supportsVariables: true },
        {
          key: 'unit',
          label: 'Satuan',
          type: 'select',
          required: true,
          defaultValue: 'minutes',
          options: [
            { label: 'Detik', value: 'seconds' },
            { label: 'Menit', value: 'minutes' },
            { label: 'Jam', value: 'hours' },
            { label: 'Hari', value: 'days' },
          ],
        },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const amount = Number(ctx.parameters.amount ?? 0)
        if (!Number.isFinite(amount) || amount <= 0) throw new Error('Durasi tunda harus lebih besar dari 0.')
        const unit = String(ctx.parameters.unit ?? 'minutes')
        const mult = unit === 'seconds' ? 1_000 : unit === 'minutes' ? MINUTE_MS : unit === 'hours' ? HOUR_MS : unit === 'days' ? DAY_MS : 0
        if (!mult) throw new Error(`Satuan durasi "${unit}" tidak dikenal.`)
        const delayMs = Math.min(MAX_DELAY_MS, Math.floor(amount * mult))
        const resumeAt = ctx.now + delayMs
        return {
          kind: 'delay',
          resumeAt,
          output: { delayMs, resumeAt, resumeIso: new Date(resumeAt).toISOString() },
        }
      },
    },
    {
      key: 'delayUntil',
      name: 'Tunda Sampai Waktu',
      description: 'Lanjutkan alur pada timestamp ISO atau epoch ms tertentu.',
      type: 'action',
      fields: [
        { key: 'timestamp', label: 'Waktu Target (ISO / epoch ms)', type: 'string', required: true, supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const raw = ctx.parameters.timestamp
        const targetMs = typeof raw === 'number' ? raw : Date.parse(String(raw ?? ''))
        if (!Number.isFinite(targetMs)) throw new Error('Waktu target tidak valid.')
        const resumeAt = Math.min(ctx.now + MAX_DELAY_MS, Math.max(ctx.now, Math.floor(targetMs)))
        return {
          kind: 'delay',
          resumeAt,
          output: { resumeAt, resumeIso: new Date(resumeAt).toISOString() },
        }
      },
    },
  ],
}

/* =========================================================================
 * 7. Datastore
 * ========================================================================= */

const datastoreApp: AppDefinition = {
  key: 'datastore',
  name: 'Datastore',
  description: 'Simpan dan baca data key-value persisten antar eksekusi alur.',
  category: 'core',
  requiresConnection: false,
  authFields: [],
  triggers: [],
  actions: [
    {
      key: 'getValue',
      name: 'Ambil Nilai',
      description: 'Baca nilai dari Datastore berdasarkan kunci.',
      type: 'action',
      fields: [
        { key: 'key', label: 'Kunci', type: 'string', required: true, supportsVariables: true },
        { key: 'defaultValue', label: 'Nilai Default', type: 'json', supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const key = String(ctx.parameters.key ?? '').trim()
        if (!key) throw new Error('Kunci datastore wajib diisi.')
        const stored = await ctx.datastore.get(key)
        const found = stored !== null
        const value = found ? stored : (ctx.parameters.defaultValue ?? null)
        return { kind: 'ok', output: { key, found, value } }
      },
    },
    {
      key: 'setValue',
      name: 'Simpan Nilai',
      description: 'Simpan atau perbarui nilai JSON di Datastore.',
      type: 'action',
      fields: [
        { key: 'key', label: 'Kunci', type: 'string', required: true, supportsVariables: true },
        { key: 'value', label: 'Nilai', type: 'json', required: true, supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const key = String(ctx.parameters.key ?? '').trim()
        if (!key) throw new Error('Kunci datastore wajib diisi.')
        const value = ctx.parameters.value ?? null
        await ctx.datastore.set(key, value)
        return { kind: 'ok', output: { key, value, saved: true } }
      },
    },
    {
      key: 'deleteValue',
      name: 'Hapus Nilai',
      description: 'Hapus satu entri dari Datastore.',
      type: 'action',
      fields: [
        { key: 'key', label: 'Kunci', type: 'string', required: true, supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const key = String(ctx.parameters.key ?? '').trim()
        if (!key) throw new Error('Kunci datastore wajib diisi.')
        const deleted = await ctx.datastore.del(key)
        return { kind: 'ok', output: { key, deleted } }
      },
    },
  ],
}

export const CORE_APPS: readonly AppDefinition[] = [
  webhookApp,
  schedulerApp,
  httpApp,
  filterApp,
  formatterApp,
  delayApp,
  datastoreApp,
]
