// Portable Flow JSON export/import and curated starter templates.
import { isPlainObject, LIMITS, STEP_TYPES, type FlowDetail, type JsonObject, type StepInput, type StepType } from './contract'

export type ExportedStep = {
  type: StepType
  app_key: string
  action_key: string
  name: string
  parameters: JsonObject
}

export type FlowExportPayload = {
  version: 1
  name: string
  steps: ExportedStep[]
}

export type FlowTemplate = FlowExportPayload & {
  id: string
  description: string
  tags: string[]
}

/** Export a flow to portable JSON (intentionally strips hook_token, hook_secret, connection_id, and last_test). */
export function buildFlowExport(detail: FlowDetail): FlowExportPayload {
  return {
    version: 1,
    name: detail.name,
    steps: detail.steps.map(s => ({
      type: s.type,
      app_key: s.app_key,
      action_key: s.action_key,
      name: s.name,
      parameters: s.parameters,
    })),
  }
}

export function parseFlowExport(raw: unknown): { name: string; steps: StepInput[] } | null {
  if (!isPlainObject(raw)) return null
  if (typeof raw.name !== 'string') return null
  const name = raw.name.trim()
  if (!name || name.length > LIMITS.flowName) return null
  if (!Array.isArray(raw.steps) || raw.steps.length > 50) return null

  const steps: StepInput[] = []
  let triggerCount = 0
  for (const item of raw.steps) {
    if (!isPlainObject(item)) return null
    if (typeof item.type !== 'string' || !(STEP_TYPES as readonly string[]).includes(item.type)) return null
    if (typeof item.app_key !== 'string' || !/^[a-z0-9-]{1,64}$/.test(item.app_key)) return null
    if (typeof item.action_key !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(item.action_key)) return null
    if (item.type === 'trigger') triggerCount++
    if (triggerCount > 1) return null

    const stepName = typeof item.name === 'string' && item.name.trim()
      ? item.name.trim().slice(0, LIMITS.stepName)
      : undefined
    const parameters = isPlainObject(item.parameters) ? (item.parameters as JsonObject) : {}
    if (JSON.stringify(parameters).length > LIMITS.parametersBytes) return null

    steps.push({
      type: item.type as StepType,
      app_key: item.app_key,
      action_key: item.action_key,
      name: stepName,
      parameters,
    })
  }
  return { name, steps }
}

export const STARTER_TEMPLATES: readonly FlowTemplate[] = [
  {
    id: 'order-webhook-telegram',
    version: 1,
    name: 'Notifikasi Order Lunas ke Telegram',
    description: 'Terima webhook order, saring hanya status paid, format nominal, lalu kirim notifikasi ke Telegram.',
    tags: ['Webhook', 'Filter', 'Formatter', 'Telegram'],
    steps: [
      { type: 'trigger', app_key: 'webhook', action_key: 'catchRawWebhook', name: 'Webhook Order Masuk', parameters: { workSynchronously: false, verifyMode: 'none', verifyHeader: 'x-webhook-secret' } },
      { type: 'action', app_key: 'filter', action_key: 'continueIf', name: 'Hanya Order Lunas', parameters: { combinator: 'and', rules: [{ left: '{{trigger.body.status}}', operator: 'equals', right: 'paid' }] } },
      { type: 'action', app_key: 'formatter', action_key: 'number', name: 'Format Nominal', parameters: { operation: 'format', a: '{{trigger.body.amount}}', locale: 'id-ID' } },
      { type: 'action', app_key: 'telegram', action_key: 'sendMessage', name: 'Kirim Notif Telegram', parameters: { chatId: '', text: 'Order baru #{{trigger.body.order_id}} lunas sebesar Rp {{step2.result}}!', parseMode: 'none', disableNotification: false } },
    ],
  },
  {
    id: 'public-form-sheets-email',
    version: 1,
    name: 'Formulir Publik ke Google Sheets & Email',
    description: 'Sediakan halaman formulir publik (/f/:token), catat ke Google Sheets, lalu kirim email konfirmasi.',
    tags: ['Formulir Publik', 'Google Sheets', 'Email'],
    steps: [
      {
        type: 'trigger',
        app_key: 'form',
        action_key: 'submission',
        name: 'Formulir Pendaftaran',
        parameters: {
          title: 'Formulir Pendaftaran',
          description: 'Isi data Anda di bawah ini untuk mendaftar.',
          submitLabel: 'Daftar Sekarang',
          successMessage: 'Terima kasih! Pendaftaran Anda sudah kami terima.',
          fields: [
            { name: 'nama', label: 'Nama Lengkap', type: 'text', required: true },
            { name: 'email', label: 'Email', type: 'email', required: true },
            { name: 'catatan', label: 'Catatan', type: 'textarea', required: false },
          ],
        },
      },
      { type: 'action', app_key: 'sheets', action_key: 'appendRow', name: 'Simpan ke Google Sheets', parameters: { spreadsheetId: '', sheetName: 'Pendaftaran', values: ['{{trigger.submittedAt}}', '{{trigger.fields.nama}}', '{{trigger.fields.email}}', '{{trigger.fields.catatan}}'] } },
      { type: 'action', app_key: 'email', action_key: 'sendEmail', name: 'Email Konfirmasi', parameters: { to: '{{trigger.fields.email}}', subject: 'Pendaftaran Diterima', text: 'Halo {{trigger.fields.nama}}, pendaftaran Anda telah kami terima.' } },
    ],
  },
  {
    id: 'rss-to-discord',
    version: 1,
    name: 'Pantau RSS Blog ke Discord',
    description: 'Cek artikel baru dari feed RSS/Atom setiap 15 menit dan teruskan otomatis ke channel Discord.',
    tags: ['RSS', 'Polling', 'Discord'],
    steps: [
      { type: 'trigger', app_key: 'rss', action_key: 'newFeedItem', name: 'Pantau Feed RSS', parameters: { feedUrl: 'https://blog.example.com/rss.xml', intervalMinutes: 15 } },
      { type: 'action', app_key: 'discord', action_key: 'sendWebhookMessage', name: 'Kirim ke Discord', parameters: { webhookUrl: '', content: '**{{trigger.title}}**\n{{trigger.link}}' } },
    ],
  },
  {
    id: 'webhook-expression-respond',
    version: 1,
    name: 'API Kalkulator Diskon (Expression)',
    description: 'Terima JSON via webhook sinkron, hitung harga setelah diskon memakai Expression aman, lalu balas JSON.',
    tags: ['Webhook', 'Expression', 'Sinkron'],
    steps: [
      { type: 'trigger', app_key: 'webhook', action_key: 'catchRawWebhook', name: 'Terima Payload Harga', parameters: { workSynchronously: true, verifyMode: 'none', verifyHeader: 'x-webhook-secret' } },
      { type: 'action', app_key: 'expression', action_key: 'evaluate', name: 'Hitung Diskon 10%', parameters: { inputs: { amount: '{{trigger.body.amount}}' }, expression: 'amount >= 100000 ? round(amount * 0.9) : amount' } },
      { type: 'action', app_key: 'webhook', action_key: 'respondWith', name: 'Balas Harga Akhir', parameters: { statusCode: 200, headers: {}, body: { ok: true, original: '{{trigger.body.amount}}', final_amount: '{{step1.result}}' } } },
    ],
  },
]
