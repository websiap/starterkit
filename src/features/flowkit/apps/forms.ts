// Built-in Public Form trigger app (`/f/:hookToken` zero-JS SSR form).
import { isPlainObject } from '../contract'
import type { AppDefinition, OperationContext, OperationResult } from './types'

export type PublicFormField = {
  name: string
  label: string
  type: 'text' | 'email' | 'number' | 'textarea'
  required?: boolean
  placeholder?: string
}

export function normalizeFormFields(raw: unknown): PublicFormField[] {
  if (!Array.isArray(raw)) {
    return [
      { name: 'nama', label: 'Nama Lengkap', type: 'text', required: true },
      { name: 'email', label: 'Email', type: 'email', required: true },
      { name: 'pesan', label: 'Pesan', type: 'textarea', required: false },
    ]
  }
  const allowed = new Set(['text', 'email', 'number', 'textarea'])
  const out: PublicFormField[] = []
  for (const item of raw) {
    if (!isPlainObject(item)) continue
    const name = String(item.name ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '')
    const label = String(item.label ?? name).trim()
    if (!name || !label) continue
    const type = allowed.has(String(item.type)) ? (String(item.type) as PublicFormField['type']) : 'text'
    out.push({
      name,
      label,
      type,
      required: item.required === true,
      placeholder: typeof item.placeholder === 'string' ? item.placeholder : undefined,
    })
  }
  return out
}

export const formApp: AppDefinition = {
  key: 'form',
  name: 'Formulir Publik',
  description: 'Sediakan halaman formulir publik (/f/:token) tanpa JavaScript yang langsung memicu alur saat dikirim.',
  category: 'core',
  requiresConnection: false,
  authFields: [],
  triggers: [
    {
      key: 'submission',
      name: 'Kiriman Formulir Publik',
      description: 'Memicu alur setiap kali pengunjung mengisi dan mengirim formulir publik alur ini.',
      type: 'trigger',
      triggerMode: 'form',
      fields: [
        { key: 'title', label: 'Judul Formulir', type: 'string', required: true, defaultValue: 'Formulir Pendaftaran' },
        { key: 'description', label: 'Deskripsi Singkat', type: 'text', defaultValue: 'Isi data di bawah ini lalu klik Kirim.' },
        { key: 'submitLabel', label: 'Label Tombol Kirim', type: 'string', defaultValue: 'Kirim' },
        { key: 'successMessage', label: 'Pesan Setelah Terkirim', type: 'text', defaultValue: 'Terima kasih! Data Anda telah kami terima.' },
        {
          key: 'fields',
          label: 'Daftar Field Formulir',
          type: 'json',
          required: true,
          defaultValue: [
            { name: 'nama', label: 'Nama Lengkap', type: 'text', required: true },
            { name: 'email', label: 'Email', type: 'email', required: true },
            { name: 'pesan', label: 'Pesan', type: 'textarea', required: false },
          ],
          description: 'Array JSON berisi { name, label, type: "text"|"email"|"number"|"textarea", required }.',
        },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const body = isPlainObject(ctx.request?.body) ? ctx.request.body : {}
        return {
          kind: 'ok',
          output: {
            fields: body,
            submittedAt: new Date(ctx.now).toISOString(),
          },
        }
      },
    },
  ],
  actions: [],
}
