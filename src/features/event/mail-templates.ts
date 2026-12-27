// Email templates (SPEC: "Template email"), pure: the built-in texts, the `{{variables}}` they may use, checking what
// an organizer wrote, filling it in, and laying it out. The browser's editor and the Durable Object both import it.
import { accentForeground, ORDER_MAIL_LABELS, type OrderMailKind } from './contract'

export type MailTemplate = { enabled: boolean; subject: string; heading: string; body: string; button: string }
/** Where a template comes from: this event's own, the organizer's for all events, or the built-in one. */
export type MailTemplateSource = 'event' | 'global' | 'default'
export type MailTemplateView = { kind: OrderMailKind; template: MailTemplate; source: MailTemplateSource }
export type MailTemplateList = { mail_ready: boolean; templates: MailTemplateView[] }
export const MAIL_KINDS = Object.keys(ORDER_MAIL_LABELS) as OrderMailKind[]
export const MAIL_LIMITS = { subject: 200, heading: 120, body: 5000, button: 40 } as const

export const MAIL_WHEN: Record<OrderMailKind, string> = {
  completed: 'Pesanan gratis dibuat, pembayaran online masuk, atau transfer ditandai lunas.',
  transfer: 'Pembeli memilih transfer manual, atau pesanan manual belum dibayar.',
  cancelled: 'Penyelenggara membatalkan pesanan.',
  refunded: 'Penyelenggara mencatat refund.',
  needs_refund: 'Pembayaran masuk untuk pesanan yang sudah kedaluwarsa atau dibatalkan.',
  rescheduled: 'Penyelenggara mengubah waktu acara yang tiketnya sudah dipesan, dan memilih memberi tahu pembeli.',
  date_cancelled: 'Penyelenggara membatalkan acara, atau salah satu tanggalnya, yang sudah punya pesanan.',
  refund_requested: 'Pembeli memilih “Tidak bisa hadir” setelah jadwal berubah, dan uangnya perlu dikembalikan.',
}

export const MAIL_VARIABLES = {
  nama_pemesan: 'Nama pemesan', kode_pesanan: 'Kode pesanan', acara: 'Judul acara', jadwal: 'Tanggal dan jam', lokasi: 'Lokasi', isi_pesanan: 'Tiket dan produk', total: 'Total pesanan',
  penyelenggara: 'Nama penyelenggara', kontak: 'Kontak penyelenggara', link_pesanan: 'Tautan halaman pesanan',
  link_tiket: 'Tautan tiket', jumlah_tiket: 'Jumlah tiket, mis. “2 tiket”', jumlah_dibayar: 'Uang yang diterima; kosong bila gratis', info_online: 'Keterangan tautan bergabung; kosong bila tatap muka',
  batas_bayar: 'Batas waktu transfer', instruksi_transfer: 'Instruksi transfer',
  jumlah_refund: 'Dana yang dikembalikan', info_tiket: '“Tiket Anda tetap berlaku.”; kosong bila tidak',
  jadwal_lama: 'Jadwal lama', alasan: 'Alasan penyelenggara; kosong bila tidak diisi', batas_refund: 'Batas “Tidak bisa hadir”; kosong bila tidak ditawarkan', info_refund: 'Keterangan uang kembali; kosong bila tidak ada',
} as const
export type MailVariable = keyof typeof MAIL_VARIABLES
export type MailValues = Record<MailVariable, string>
const COMMON: MailVariable[] = ['nama_pemesan', 'kode_pesanan', 'acara', 'jadwal', 'lokasi', 'isi_pesanan', 'total', 'penyelenggara', 'kontak', 'link_pesanan']
const EXTRA: Record<OrderMailKind, MailVariable[]> = {
  completed: ['link_tiket', 'jumlah_tiket', 'jumlah_dibayar', 'info_online'], transfer: ['batas_bayar', 'instruksi_transfer'],
  cancelled: ['jumlah_refund'], refunded: ['jumlah_refund', 'info_tiket'], needs_refund: ['jumlah_dibayar'],
  rescheduled: ['jadwal_lama', 'alasan', 'batas_refund', 'info_refund'], date_cancelled: ['alasan', 'info_refund'], refund_requested: ['jumlah_refund'],
}
/** The variables a kind of email knows. */
export const variablesOf = (kind: OrderMailKind): MailVariable[] => [...COMMON, ...EXTRA[kind]]

export const DEFAULT_MAILS: Record<OrderMailKind, MailTemplate> = {
  completed: {
    enabled: true, subject: 'Pesanan {{kode_pesanan}} selesai: {{acara}}', heading: 'Pesanan Anda selesai', button: 'Lihat tiket',
    body: `Halo {{nama_pemesan}},

Terima kasih, pesanan Anda untuk {{acara}} sudah selesai.

Pembayaran {{jumlah_dibayar}} sudah kami terima.

Pesanan ini berisi {{jumlah_tiket}}. Tunjukkan kode QR-nya saat masuk, dari ponsel atau dicetak.

{{info_online}}`,
  },
  transfer: {
    enabled: true, subject: 'Menunggu pembayaran: pesanan {{kode_pesanan}}', heading: 'Selesaikan pembayaran', button: 'Buka pesanan',
    body: `Halo {{nama_pemesan}},

Transfer {{total}} sebelum {{batas_bayar}} supaya tiket Anda tidak dilepas.

Cara transfer:
{{instruksi_transfer}}

Sesudah transfer, buka halaman pesanan lalu pilih “Saya sudah bayar”. Kami kabari lagi setelah pembayaran diperiksa.`,
  },
  cancelled: {
    enabled: true, subject: 'Pesanan {{kode_pesanan}} dibatalkan: {{acara}}', heading: 'Pesanan dibatalkan', button: 'Buka pesanan',
    body: `Halo {{nama_pemesan}},

Pesanan ini sudah dibatalkan, dan tiketnya tidak berlaku lagi.

Penyelenggara mencatat pengembalian dana {{jumlah_refund}} untuk pesanan ini.`,
  },
  refunded: {
    enabled: true, subject: 'Pengembalian dana untuk pesanan {{kode_pesanan}}', heading: 'Pengembalian dana', button: 'Buka pesanan',
    body: `Halo {{nama_pemesan}},

Penyelenggara mencatat pengembalian dana {{jumlah_refund}} untuk pesanan ini.

{{info_tiket}}`,
  },
  needs_refund: {
    enabled: true, subject: 'Pembayaran pesanan {{kode_pesanan}} akan dikembalikan', heading: 'Tiket tidak bisa diterbitkan', button: 'Buka pesanan',
    body: `Halo {{nama_pemesan}},

Pembayaran {{jumlah_dibayar}} kami terima, tetapi pesanan ini sudah kedaluwarsa atau dibatalkan saat pembayaran masuk.

Penyelenggara akan mengembalikan dana Anda.`,
  },
  rescheduled: {
    enabled: true, subject: 'Jadwal berubah: {{acara}}', heading: 'Jadwal acara berubah', button: 'Buka pesanan',
    body: `Halo {{nama_pemesan}},

Jadwal {{acara}} berubah.

Jadwal lama: {{jadwal_lama}}
Jadwal baru: {{jadwal}}

Alasan: {{alasan}}

Bisa hadir di jadwal baru? Anda tidak perlu melakukan apa-apa. Pesanan, tiket, dan kode QR Anda tetap sama.

Tidak bisa hadir? Buka halaman pesanan lalu pilih “Tidak bisa hadir” paling lambat {{batas_refund}}.

{{info_refund}}`,
  },
  date_cancelled: {
    enabled: true, subject: 'Dibatalkan: {{acara}}', heading: 'Acara dibatalkan', button: 'Buka pesanan',
    body: `Halo {{nama_pemesan}},

{{acara}} pada {{jadwal}} dibatalkan oleh penyelenggara. Tiket pesanan ini tidak berlaku lagi.

Alasan: {{alasan}}

{{info_refund}}`,
  },
  refund_requested: {
    enabled: true, subject: 'Permintaan refund pesanan {{kode_pesanan}} diterima', heading: 'Permintaan refund diterima', button: 'Buka pesanan',
    body: `Halo {{nama_pemesan}},

Anda memilih tidak bisa hadir di {{acara}}. Tiket pesanan ini tidak berlaku lagi.

Penyelenggara akan mengembalikan uang Anda sebesar {{jumlah_refund}}.

Bukan Anda yang meminta? Segera hubungi penyelenggara.`,
  },
}

const VARIABLE = /\{\{\s*([^{}]*?)\s*\}\}/g

/** Validates a template an organizer wrote. A variable this kind does not know is refused, so a typo never reaches a buyer. */
export function parseMailTemplate(kind: OrderMailKind, value: unknown): MailTemplate | string {
  if (typeof value !== 'object' || value === null) return 'Data tidak valid.'
  const input = value as Record<string, unknown>
  const labels = { subject: 'Subjek', heading: 'Judul', body: 'Isi', button: 'Label tombol' } as const
  const out: MailTemplate = { enabled: input.enabled !== false, subject: '', heading: '', body: '', button: '' }
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    const raw = input[key]
    if (typeof raw !== 'string' || !raw.trim()) return `${labels[key]} wajib diisi.`
    const text = key === 'body' ? raw.replace(/\r\n?/g, '\n').trim() : raw.replace(/\s+/g, ' ').trim()
    if (text.length > MAIL_LIMITS[key]) return `${labels[key]} maks. ${MAIL_LIMITS[key].toLocaleString('id-ID')} karakter.`
    for (const [whole, name] of text.matchAll(VARIABLE)) if (!(variablesOf(kind) as string[]).includes(name!.toLowerCase())) return `${labels[key]}: variabel ${whole} tidak dikenal untuk email ini.`
    out[key] = text
  }
  return out
}

/** Fills the variables in one pass: a value that looks like a variable stays text. */
const fill = (text: string, values: MailValues) => text.replace(VARIABLE, (_, name: string) => values[name.toLowerCase() as MailVariable] ?? '')

/** The body's paragraphs. One that uses a variable with nothing to say is left out ("Pembayaran … kami terima" of a free order). */
const paragraphs = (body: string, values: MailValues) => body.split(/\n\s*\n/)
  .filter((part) => [...part.matchAll(VARIABLE)].every(([, name]) => values[name!.toLowerCase() as MailVariable]))
  .map((part) => fill(part, values).trim()).filter(Boolean)

/** What stays the same around every template: the order's details, its links, and the footer. */
export type MailFrame = { rows: [label: string, value: string][]; notes: string[]; organizer: string; footer: string[]; accent: string }
export type RenderedMail = { subject: string; text: string; html: string }

export function renderMail(template: MailTemplate, values: MailValues, frame: MailFrame): RenderedMail {
  const subject = fill(template.subject, values).replace(/\s+/g, ' ').trim().slice(0, 300) || fill('Pesanan {{kode_pesanan}}', values)
  const parts = [...paragraphs(template.body, values), ...frame.notes]
  // The button opens the tickets when there are any; the order page is always one click away too.
  const links = [
    ...(values.link_tiket ? [{ label: fill(template.button, values), url: values.link_tiket }] : []),
    ...(values.link_pesanan ? [{ label: values.link_tiket ? 'Buka pesanan' : fill(template.button, values), url: values.link_pesanan }] : []),
  ]
  return layoutMail(subject, fill(template.heading, values), parts, links, frame)
}

/** A finished mail as text and HTML. Everything passed in is escaped here. */
export function layoutMail(subject: string, heading: string, parts: string[], links: { label: string; url: string }[], frame: MailFrame): RenderedMail {
  const text = [
    ...parts, ...(frame.rows.length ? [frame.rows.map(([label, value]) => `${label}: ${value}`).join('\n')] : []),
    ...links.map((link) => `${link.label}:\n${link.url}`), '--', [frame.organizer, ...frame.footer].join('\n'),
  ].join('\n\n')
  return { subject, text, html: html(subject, heading, parts, links, frame) }
}

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** Text as HTML: escaped, line breaks kept, web addresses clickable. */
const rich = (value: string) => value.split(/(https?:\/\/[^\s<>"']+)/).map((part, index) => index % 2 ? `<a href="${escape(part)}" style="color:inherit">${escape(part)}</a>` : escape(part).replace(/\n/g, '<br>')).join('')

/** One column with inline styles: mail apps drop style sheets. */
function html(subject: string, heading: string, parts: string[], links: { label: string; url: string }[], { rows, organizer, footer, accent }: MailFrame): string {
  const p = (text: string, margin = '0 0 14px') => `<p style="margin:${margin};overflow-wrap:anywhere">${rich(text)}</p>`
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f2;color:#1c1c1a;font:15px/1.55 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif">
<div style="max-width:560px;margin:0 auto">
<p style="margin:0 0 12px;font-weight:600">${escape(organizer)}</p>
<div style="background:#ffffff;border:1px solid #e3e3df;border-top:4px solid ${accent};border-radius:12px;padding:24px">
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${escape(heading)}</h1>
${parts.map((text) => p(text)).join('\n')}
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 18px;font-size:14px">
${rows.map(([label, value]) => `<tr><td style="padding:7px 12px 7px 0;border-top:1px solid #ececea;color:#6b6b66;vertical-align:top;white-space:nowrap">${escape(label)}</td><td style="padding:7px 0;border-top:1px solid #ececea">${escape(value)}</td></tr>`).join('\n')}
</table>
${links.map((link, index) => index === 0
    ? `<a href="${escape(link.url)}" style="display:inline-block;margin:0 14px 8px 0;padding:11px 18px;background:${accent};color:${accentForeground(accent)};border-radius:8px;text-decoration:none;font-weight:600">${escape(link.label)}</a>`
    : `<a href="${escape(link.url)}" style="display:inline-block;padding:11px 0;color:#1c1c1a">${escape(link.label)}</a>`).join('\n')}
</div>
<div style="padding:14px 4px;color:#6b6b66;font-size:13px">${footer.map((text) => p(text, '0 0 4px')).join('')}</div>
</div></body></html>`
}
