import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { spreadsheetUrl } from './contract'
import { GoogleApiError, GoogleCredentialError, GoogleTransportError } from './google-auth'

export const apiMissing = (c: Context<Env>) => c.json({ error: 'API tidak ditemukan.' }, 404)
export const googleSetup = (c: Context<Env>) => c.json({ error: 'Hubungkan atau perbaiki kredensial di Pengaturan Google terlebih dahulu.', code: 'google_setup' }, 409)
export const connectionChanged = (c: Context<Env>) => c.json({ error: 'Koneksi Google atau izin API baru saja berubah. Silakan coba lagi.', code: 'connection_changed' }, 409)
export const editorRequired = (c: Context<Env>, email: string, id: string) => c.json({
  error: 'Bagikan spreadsheet ke Service Account sebagai Editor untuk mengaktifkan operasi tulis.', code: 'editor_required', email, spreadsheet_url: spreadsheetUrl(id),
}, 403)

export function googleFailure(c: Context<Env>, error: unknown, sheet?: { id: string; email: string; editor?: true }) {
  if (error instanceof GoogleCredentialError) {
    if (error.invalid && !sheet) return c.json({ error: 'Kredensial ditolak Google. Periksa JSON atau buat kunci Service Account baru.' }, 400)
    if (error.invalid) return googleSetup(c)
    return c.json({ error: 'Google tidak dapat memverifikasi kredensial. Coba lagi.' }, 502)
  }
  if (error instanceof GoogleApiError) {
    const reasons = error.reasons.map(reason => reason.toLowerCase())
    if (reasons.some(reason => reason === 'service_disabled' || reason === 'accessnotconfigured')) {
      return c.json({ error: `Aktifkan Google ${sheet?.editor ? 'Drive' : 'Sheets'} API di proyek Google Cloud, lalu coba lagi.` }, 502)
    }
    if (error.status === 429 || reasons.some(reason => /quota|ratelimit|rate_limit|resource_exhausted|dailylimit/.test(reason))) {
      return c.json({ error: 'Batas permintaan Google tercapai. Coba lagi nanti.' }, 503)
    }
    if (sheet && (error.status === 404 || (error.status === 403 && (!reasons.length || reasons.some(reason => ['forbidden', 'permission_denied', 'insufficientfilepermissions'].includes(reason)))))) {
      if (sheet.editor) return editorRequired(c, sheet.email, sheet.id)
      return c.json({
        error: 'Spreadsheet tidak dapat dibaca. Periksa URL dan bagikan ke Service Account minimal sebagai Viewer.',
        code: 'share_required', email: sheet.email, spreadsheet_url: spreadsheetUrl(sheet.id),
      }, error.status)
    }
  }
  if (error instanceof GoogleApiError || error instanceof GoogleTransportError) return c.json({ error: 'Google tidak dapat memeriksa akses. Periksa konfigurasi Google Cloud dan coba lagi.' }, 502)
  throw error
}
