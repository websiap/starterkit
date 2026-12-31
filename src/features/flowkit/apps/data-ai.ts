// Phase 3 data, AI, and polling integrations:
// sheets (Google Sheets Service Account JWT WebCrypto), ai (OpenAI/Anthropic/OpenRouter direct fetch), rss (polling).
import {
  AI_DEFAULT_MODELS,
  buildAnthropicPayload,
  buildChatCompletionPayload,
  formatAiApiError,
} from '../ai-models'
import { isPlainObject } from '../contract'
import { assertSafeUrl } from './ssrf'
import type { AppDefinition, OperationContext, OperationResult, PollItem } from './types'

const encoder = new TextEncoder()

async function readJson<T>(res: Response): Promise<Partial<T>> {
  return res.json<T>().catch(() => ({} as Partial<T>))
}

/* =========================================================================
 * Google Service Account JWT helper (adapted from usecase/sheetapi)
 * ========================================================================= */

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets'

function base64url(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const clean = pem
    .replace(/-----BEGIN [A-Z ]+-----/g, '')
    .replace(/-----END [A-Z ]+-----/g, '')
    .replace(/\s+/g, '')
  const binary = atob(clean)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function getGoogleAccessToken(ctx: OperationContext): Promise<string> {
  const raw = ctx.credentials?.serviceAccountJson
  let parsed: { client_email?: string; private_key?: string }
  if (typeof raw === 'string') {
    try { parsed = JSON.parse(raw) as { client_email?: string; private_key?: string } } catch { throw new Error('Format JSON Service Account tidak valid.') }
  } else if (isPlainObject(raw)) {
    parsed = raw as { client_email?: string; private_key?: string }
  } else {
    throw new Error('Koneksi Google Sheets membutuhkan Service Account JSON.')
  }

  const clientEmail = parsed.client_email?.trim()
  const privateKey = parsed.private_key?.trim()
  if (!clientEmail || !privateKey) {
    throw new Error('Service Account JSON harus memiliki client_email dan private_key.')
  }

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const iat = Math.floor(ctx.now / 1000)
  const claims = {
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: GOOGLE_TOKEN_URL,
    iat,
    exp: iat + 3600,
  }
  const unsigned = `eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.${base64url(encoder.encode(JSON.stringify(claims)))}`
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(unsigned))
  const assertion = `${unsigned}.${base64url(new Uint8Array(sig))}`

  const res = await ctx.fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(ctx.httpTimeoutMs),
  })
  const data = await readJson<{ access_token: string; error_description: string }>(res)
  if (!res.ok || !data.access_token) {
    throw new Error(`OAuth Google gagal (${res.status}): ${data.error_description ?? 'cek kredensial Service Account.'}`)
  }
  return data.access_token
}

function extractSpreadsheetId(raw: unknown): string {
  const text = String(raw ?? '').trim()
  if (!text) throw new Error('Spreadsheet ID atau URL wajib diisi.')
  const match = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(text)
  return match ? match[1]! : text
}

async function fetchSheetValues(ctx: OperationContext, spreadsheetId: string, sheetName: string): Promise<string[][]> {
  const token = await getGoogleAccessToken(ctx)
  const range = encodeURIComponent(sheetName)
  const res = await ctx.fetch(`${GOOGLE_SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${range}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(ctx.httpTimeoutMs),
  })
  const data = await readJson<{ values: string[][]; error: { message?: string } }>(res)
  if (!res.ok) throw new Error(`Google Sheets gagal (${res.status}): ${data.error?.message ?? 'pastikan sheet sudah dibagikan ke Service Account.'}`)
  return data.values ?? []
}

function rowsToObjects(values: string[][]): { rowNumber: number; row: Record<string, string>; values: string[] }[] {
  if (values.length < 2) return []
  const headers = values[0]!.map((h, i) => h.trim() || `col_${i + 1}`)
  return values.slice(1).map((cells, idx) => {
    const row: Record<string, string> = {}
    for (let c = 0; c < headers.length; c++) {
      row[headers[c]!] = cells[c] ?? ''
    }
    return { rowNumber: idx + 2, row, values: cells }
  })
}

const sheetsApp: AppDefinition = {
  key: 'sheets',
  name: 'Google Sheets',
  description: 'Baca, cari, tambah, perbarui, dan pantau baris baru Google Sheets memakai Service Account.',
  category: 'integration',
  requiresConnection: true,
  authFields: [
    {
      key: 'serviceAccountJson',
      label: 'Service Account JSON',
      type: 'text',
      required: true,
      placeholder: '{"type":"service_account","client_email":"…","private_key":"-----BEGIN PRIVATE KEY-----\\n…"}',
      description: 'Tempel isi file JSON Service Account Google Cloud. Bagikan spreadsheet ke client_email tersebut.',
    },
  ],
  triggers: [
    {
      key: 'newRow',
      name: 'Baris Baru (Polling)',
      description: 'Memeriksa baris baru di tab spreadsheet secara berkala (baris 1 dianggap header kolom).',
      type: 'trigger',
      triggerMode: 'poll',
      fields: [
        { key: 'spreadsheetId', label: 'Spreadsheet ID / URL', type: 'string', required: true },
        { key: 'sheetName', label: 'Nama Tab (Sheet)', type: 'string', required: true, defaultValue: 'Sheet1' },
        { key: 'intervalMinutes', label: 'Interval Polling (menit)', type: 'number', defaultValue: 15 },
      ],
      async poll(ctx: OperationContext): Promise<PollItem[]> {
        const id = extractSpreadsheetId(ctx.parameters.spreadsheetId)
        const sheetName = String(ctx.parameters.sheetName ?? 'Sheet1').trim() || 'Sheet1'
        const values = await fetchSheetValues(ctx, id, sheetName)
        return rowsToObjects(values).map(item => ({
          itemKey: `row:${item.rowNumber}`,
          data: { spreadsheetId: id, sheetName, ...item },
        }))
      },
      async run(ctx: OperationContext): Promise<OperationResult> {
        const items = await this.poll!(ctx)
        const latest = items[items.length - 1]
        return { kind: 'ok', output: latest ? latest.data : { rowNumber: null, row: {}, values: [] } }
      },
    },
  ],
  actions: [
    {
      key: 'appendRow',
      name: 'Tambah Baris',
      description: 'Tambahkan satu baris baru di bagian bawah tab Google Sheets.',
      type: 'action',
      fields: [
        { key: 'spreadsheetId', label: 'Spreadsheet ID / URL', type: 'string', required: true, supportsVariables: true },
        { key: 'sheetName', label: 'Nama Tab (Sheet)', type: 'string', required: true, defaultValue: 'Sheet1', supportsVariables: true },
        { key: 'values', label: 'Nilai Baris (Array JSON)', type: 'json', required: true, defaultValue: [], supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const id = extractSpreadsheetId(ctx.parameters.spreadsheetId)
        const sheetName = String(ctx.parameters.sheetName ?? 'Sheet1').trim() || 'Sheet1'
        const rawVals = ctx.parameters.values
        const rowValues = Array.isArray(rawVals)
          ? rawVals.map(v => (v === null || v === undefined ? '' : String(v)))
          : isPlainObject(rawVals)
            ? Object.values(rawVals).map(v => (v === null || v === undefined ? '' : String(v)))
            : [String(rawVals ?? '')]

        const token = await getGoogleAccessToken(ctx)
        const url = `${GOOGLE_SHEETS_API}/${encodeURIComponent(id)}/values/${encodeURIComponent(sheetName)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`
        const res = await ctx.fetch(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ values: [rowValues] }),
          signal: AbortSignal.timeout(ctx.httpTimeoutMs),
        })
        const data = await readJson<{ updates: { updatedRange?: string; updatedRows?: number }; error: { message?: string } }>(res)
        if (!res.ok) throw new Error(`Google Sheets append gagal (${res.status}): ${data.error?.message ?? 'pastikan akses Editor.'}`)
        return {
          kind: 'ok',
          output: {
            ok: true,
            updatedRange: data.updates?.updatedRange ?? null,
            updatedRows: data.updates?.updatedRows ?? 1,
            values: rowValues,
          },
        }
      },
    },
    {
      key: 'lookupRows',
      name: 'Cari Baris',
      description: 'Cari baris yang nilai kolomnya cocok dengan kata kunci.',
      type: 'action',
      fields: [
        { key: 'spreadsheetId', label: 'Spreadsheet ID / URL', type: 'string', required: true, supportsVariables: true },
        { key: 'sheetName', label: 'Nama Tab (Sheet)', type: 'string', required: true, defaultValue: 'Sheet1', supportsVariables: true },
        { key: 'column', label: 'Nama Kolom (Header)', type: 'string', required: true, supportsVariables: true },
        { key: 'value', label: 'Nilai yang Dicari', type: 'string', required: true, supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const id = extractSpreadsheetId(ctx.parameters.spreadsheetId)
        const sheetName = String(ctx.parameters.sheetName ?? 'Sheet1').trim() || 'Sheet1'
        const column = String(ctx.parameters.column ?? '').trim()
        const target = String(ctx.parameters.value ?? '').trim().toLowerCase()
        if (!column) throw new Error('Nama kolom pencarian wajib diisi.')

        const values = await fetchSheetValues(ctx, id, sheetName)
        const matches = rowsToObjects(values).filter(item => (item.row[column] ?? '').trim().toLowerCase() === target)
        return {
          kind: 'ok',
          output: { count: matches.length, first: matches[0] ?? null, matches },
        }
      },
    },
    {
      key: 'updateRow',
      name: 'Perbarui Baris',
      description: 'Timpa nilai pada nomor baris tertentu di tab Google Sheets.',
      type: 'action',
      fields: [
        { key: 'spreadsheetId', label: 'Spreadsheet ID / URL', type: 'string', required: true, supportsVariables: true },
        { key: 'sheetName', label: 'Nama Tab (Sheet)', type: 'string', required: true, defaultValue: 'Sheet1', supportsVariables: true },
        { key: 'rowNumber', label: 'Nomor Baris (>= 2)', type: 'number', required: true, defaultValue: 2, supportsVariables: true },
        { key: 'values', label: 'Nilai Baris (Array JSON)', type: 'json', required: true, defaultValue: [], supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const id = extractSpreadsheetId(ctx.parameters.spreadsheetId)
        const sheetName = String(ctx.parameters.sheetName ?? 'Sheet1').trim() || 'Sheet1'
        const rowNum = Number(ctx.parameters.rowNumber ?? 0)
        if (!Number.isInteger(rowNum) || rowNum < 1) throw new Error('Nomor baris tidak valid.')
        const rawVals = ctx.parameters.values
        const rowValues = Array.isArray(rawVals) ? rawVals.map(v => (v === null || v === undefined ? '' : String(v))) : [String(rawVals ?? '')]

        const token = await getGoogleAccessToken(ctx)
        const range = `${sheetName}!A${rowNum}`
        const url = `${GOOGLE_SHEETS_API}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`
        const res = await ctx.fetch(url, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ range, values: [rowValues] }),
          signal: AbortSignal.timeout(ctx.httpTimeoutMs),
        })
        const data = await readJson<{ updatedRange: string; updatedCells: number; error: { message?: string } }>(res)
        if (!res.ok) throw new Error(`Google Sheets update gagal (${res.status}): ${data.error?.message ?? 'unknown error'}`)
        return { kind: 'ok', output: { ok: true, updatedRange: data.updatedRange ?? range, updatedCells: data.updatedCells ?? rowValues.length } }
      },
    },
  ],
}

/* =========================================================================
 * AI — OpenAI / Anthropic / OpenRouter direct fetch (adapted from sapabot)
 * ========================================================================= */

const AI_DEFAULT_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  openrouter: 'https://openrouter.ai/api/v1',
}

async function callLlm(
  ctx: OperationContext,
  opts: { systemPrompt: string; prompt: string; model?: string; temperature?: number; maxTokens?: number; jsonMode?: boolean },
): Promise<{ content: string; model: string; usage: Record<string, unknown> }> {
  const provider = String(ctx.credentials?.provider ?? 'openai').toLowerCase().trim()
  const apiKey = typeof ctx.credentials?.apiKey === 'string' ? ctx.credentials.apiKey.trim() : ''
  if (!apiKey) throw new Error('Koneksi AI membutuhkan API Key.')

  const customBase = typeof ctx.credentials?.baseUrl === 'string' && ctx.credentials.baseUrl.trim()
    ? assertSafeUrl(ctx.credentials.baseUrl.trim()).toString().replace(/\/+$/, '')
    : null
  const baseUrl = customBase ?? AI_DEFAULT_URLS[provider] ?? AI_DEFAULT_URLS.openai!
  const defaultModel = AI_DEFAULT_MODELS[provider] ?? AI_DEFAULT_MODELS.openai!
  const model = (opts.model && opts.model.trim()) || defaultModel
  const maxTokens = Math.max(16, Math.min(4096, Math.floor(opts.maxTokens ?? 1024)))
  const temperature = Math.max(0, Math.min(2, opts.temperature ?? 0.3))

  if (provider === 'anthropic') {
    const res = await ctx.fetch(`${baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildAnthropicPayload({
        model,
        systemPrompt: opts.systemPrompt,
        prompt: opts.prompt,
        temperature,
        maxTokens,
      })),
      signal: AbortSignal.timeout(ctx.httpTimeoutMs),
    })
    const data = await readJson<{
      content: { type?: string; text?: string }[]
      stop_reason?: string
      usage: Record<string, unknown>
      error: { message?: string; type?: string }
    }>(res)
    if (!res.ok) {
      throw new Error(formatAiApiError({
        provider,
        status: res.status,
        model,
        defaultModel,
        apiMessage: data.error?.message,
        apiType: data.error?.type,
        isCustomBase: customBase !== null,
      }))
    }
    const content = (data.content ?? []).filter(b => b.type === 'text').map(b => b.text ?? '').join('')
    if (!content && data.stop_reason === 'max_tokens') {
      throw new Error('Batas Max Tokens habis sebelum AI sempat menulis jawaban (sebagian terpakai untuk berpikir). Naikkan nilai Max Tokens di langkah ini.')
    }
    return { content, model, usage: data.usage ?? {} }
  }

  // OpenAI & OpenRouter (OpenAI-compatible /chat/completions)
  const messages: { role: string; content: string }[] = []
  if (opts.systemPrompt) messages.push({ role: 'system', content: opts.systemPrompt })
  messages.push({ role: 'user', content: opts.prompt })

  const payload = buildChatCompletionPayload({
    model,
    messages,
    temperature,
    maxTokens,
    jsonMode: opts.jsonMode,
    provider,
  })

  const res = await ctx.fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(ctx.httpTimeoutMs),
  })
  const data = await readJson<{
    choices: { message?: { content?: string }; finish_reason?: string }[]
    usage: Record<string, unknown>
    error: { message?: string; code?: string; type?: string }
  }>(res)
  if (!res.ok) {
    throw new Error(formatAiApiError({
      provider,
      status: res.status,
      model,
      defaultModel,
      apiMessage: data.error?.message,
      apiCode: data.error?.code,
      apiType: data.error?.type,
      isCustomBase: customBase !== null,
    }))
  }
  const content = data.choices?.[0]?.message?.content ?? ''
  if (!content && data.choices?.[0]?.finish_reason === 'length') {
    throw new Error('Batas Max Tokens habis sebelum AI sempat menulis jawaban. Naikkan nilai Max Tokens di langkah ini.')
  }
  return { content, model, usage: data.usage ?? {} }
}

const aiApp: AppDefinition = {
  key: 'ai',
  name: 'AI (OpenAI / Anthropic)',
  description: 'Ringkas teks, buat balasan, atau ekstrak JSON terstruktur langsung lewat REST API (tanpa LangChain).',
  category: 'integration',
  requiresConnection: true,
  authFields: [
    { key: 'provider', label: 'Provider (openai / anthropic / openrouter)', type: 'string', required: true, placeholder: 'openai' },
    { key: 'apiKey', label: 'API Key', type: 'string', required: true, placeholder: 'sk-…' },
    { key: 'baseUrl', label: 'Base URL kustom (opsional)', type: 'string', placeholder: 'https://api.openai.com/v1' },
  ],
  triggers: [],
  actions: [
    {
      key: 'chatCompletion',
      name: 'Chat Completion',
      description: 'Kirim prompt ke model LLM dan dapatkan hasil teksnya.',
      type: 'action',
      fields: [
        {
          key: 'model',
          label: 'Model (kosongkan untuk default)',
          type: 'string',
          placeholder: 'gpt-6-luna / claude-haiku-4-5-20251001',
          description: 'Default: OpenAI gpt-6-luna, OpenRouter openai/gpt-6-luna, Anthropic claude-haiku-4-5-20251001. Tulis nama model persis seperti di layanan yang dipakai, misalnya openai/gpt-6-luna (tidak semua layanan memakai awalan). Di alamat resmi OpenAI, gpt-4o, gpt-4o-mini, gpt-4.1, dan gpt-4.1-mini berhenti pada 14 Januari 2027.',
          supportsVariables: true,
        },
        { key: 'systemPrompt', label: 'System Prompt (opsional)', type: 'text', supportsVariables: true },
        { key: 'prompt', label: 'Prompt', type: 'text', required: true, supportsVariables: true },
        {
          key: 'temperature',
          label: 'Temperature (0–2)',
          type: 'number',
          defaultValue: 0.3,
          description: 'Tidak dipakai untuk model GPT-6 dan Claude 4.7 ke atas karena penyedia tidak menerima atau mengabaikan pengaturan ini.',
        },
        {
          key: 'maxTokens',
          label: 'Max Tokens',
          type: 'number',
          defaultValue: 1024,
          description: 'Batas 16–4096 token. Untuk model GPT-6 selain luna dan sol, batas dinaikkan minimal ke 1024 agar jatah tidak habis saat berpikir; untuk Claude 4.7 ke atas, naikkan nilai ini jika jawaban terpotong.',
        },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const prompt = String(ctx.parameters.prompt ?? '').trim()
        if (!prompt) throw new Error('Prompt AI wajib diisi.')
        const res = await callLlm(ctx, {
          systemPrompt: String(ctx.parameters.systemPrompt ?? ''),
          prompt,
          model: typeof ctx.parameters.model === 'string' ? ctx.parameters.model : undefined,
          temperature: Number(ctx.parameters.temperature ?? 0.3),
          maxTokens: Number(ctx.parameters.maxTokens ?? 1024),
        })
        return { kind: 'ok', output: res }
      },
    },
    {
      key: 'structuredExtract',
      name: 'Ekstrak JSON Terstruktur',
      description: 'Minta AI mengekstrak informasi dari teks bebas menjadi objek JSON siap pakai di langkah berikutnya.',
      type: 'action',
      fields: [
        {
          key: 'model',
          label: 'Model (kosongkan untuk default)',
          type: 'string',
          placeholder: 'gpt-6-luna / claude-haiku-4-5-20251001',
          description: 'Default: OpenAI gpt-6-luna, OpenRouter openai/gpt-6-luna, Anthropic claude-haiku-4-5-20251001. Tulis nama model persis seperti di layanan yang dipakai, misalnya openai/gpt-6-luna (tidak semua layanan memakai awalan). Di alamat resmi OpenAI, gpt-4o, gpt-4o-mini, gpt-4.1, dan gpt-4.1-mini berhenti pada 14 Januari 2027.',
          supportsVariables: true,
        },
        { key: 'schemaHint', label: 'Deskripsi Field JSON yang Diminta', type: 'text', required: true, placeholder: 'Contoh: {"nama": string, "nominal": number, "kategori": string}' },
        { key: 'prompt', label: 'Teks Sumber', type: 'text', required: true, supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const prompt = String(ctx.parameters.prompt ?? '').trim()
        const schemaHint = String(ctx.parameters.schemaHint ?? '').trim()
        if (!prompt || !schemaHint) throw new Error('Deskripsi field JSON dan teks sumber wajib diisi.')
        const res = await callLlm(ctx, {
          systemPrompt: `Return ONLY valid JSON matching this structure with no markdown fences or explanation: ${schemaHint}`,
          prompt,
          model: typeof ctx.parameters.model === 'string' ? ctx.parameters.model : undefined,
          temperature: 0,
          maxTokens: 1024,
          jsonMode: true,
        })
        const cleaned = res.content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
        let data: unknown
        try {
          data = JSON.parse(cleaned)
        } catch {
          throw new Error(`Respons AI bukan JSON valid: ${cleaned.slice(0, 160)}`)
        }
        return { kind: 'ok', output: { data, raw: res.content, model: res.model, usage: res.usage } }
      },
    },
  ],
}

/* =========================================================================
 * RSS — Zero-dependency RSS 2.0 & Atom XML polling trigger
 * ========================================================================= */

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
}

function firstTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i')
  const m = re.exec(block)
  return m ? decodeXmlEntities(m[1]!) : ''
}

function atomLink(block: string): string {
  const hrefMatch = /<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i.exec(block)
  if (hrefMatch) return decodeXmlEntities(hrefMatch[1]!)
  return firstTag(block, 'link')
}

export function parseRssFeed(xml: string): { id: string; title: string; link: string; summary: string; pubDate: string; author: string }[] {
  const items: { id: string; title: string; link: string; summary: string; pubDate: string; author: string }[] = []
  const rssMatches = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)]
  if (rssMatches.length > 0) {
    for (const m of rssMatches.slice(0, 25)) {
      const block = m[1]!
      const title = firstTag(block, 'title')
      const link = firstTag(block, 'link')
      const guid = firstTag(block, 'guid')
      const summary = firstTag(block, 'description') || firstTag(block, 'content:encoded')
      const pubDate = firstTag(block, 'pubDate') || firstTag(block, 'dc:date')
      const author = firstTag(block, 'author') || firstTag(block, 'dc:creator')
      const id = guid || link || `${title}:${pubDate}`
      if (id) items.push({ id, title, link, summary, pubDate, author })
    }
    return items
  }

  const atomMatches = [...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)]
  for (const m of atomMatches.slice(0, 25)) {
    const block = m[1]!
    const title = firstTag(block, 'title')
    const link = atomLink(block)
    const id = firstTag(block, 'id') || link || title
    const summary = firstTag(block, 'summary') || firstTag(block, 'content')
    const pubDate = firstTag(block, 'published') || firstTag(block, 'updated')
    const authorBlock = firstTag(block, 'author')
    const author = firstTag(authorBlock, 'name') || authorBlock
    if (id) items.push({ id, title, link, summary, pubDate, author })
  }
  return items
}

const rssApp: AppDefinition = {
  key: 'rss',
  name: 'RSS / Atom Feed',
  description: 'Pantau artikel atau pembaruan baru dari feed RSS 2.0 maupun Atom secara berkala.',
  category: 'integration',
  requiresConnection: false,
  authFields: [],
  triggers: [
    {
      key: 'newFeedItem',
      name: 'Item Feed Baru (Polling)',
      description: 'Memicu alur untuk setiap artikel baru yang muncul pada URL feed.',
      type: 'trigger',
      triggerMode: 'poll',
      fields: [
        { key: 'feedUrl', label: 'URL Feed RSS / Atom', type: 'string', required: true, placeholder: 'https://blog.example.com/rss.xml' },
        { key: 'intervalMinutes', label: 'Interval Polling (menit)', type: 'number', defaultValue: 15 },
      ],
      async poll(ctx: OperationContext): Promise<PollItem[]> {
        const url = assertSafeUrl(ctx.parameters.feedUrl).toString()
        const res = await ctx.fetch(url, {
          headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
          signal: AbortSignal.timeout(ctx.httpTimeoutMs),
        })
        if (!res.ok) throw new Error(`Gagal mengambil feed RSS (${res.status}).`)
        const xml = await res.text()
        return parseRssFeed(xml).map(item => ({ itemKey: item.id.slice(0, 200), data: item }))
      },
      async run(ctx: OperationContext): Promise<OperationResult> {
        const items = await this.poll!(ctx)
        return { kind: 'ok', output: items[0]?.data ?? { id: null, title: '', link: '', summary: '', pubDate: '', author: '' } }
      },
    },
  ],
  actions: [],
}

export const DATA_AI_APPS: readonly AppDefinition[] = [
  sheetsApp,
  aiApp,
  rssApp,
]
