/** @jsxImportSource react */
import { useState } from 'react'
import { Copy, Link, Unplug } from 'lucide-react'
import { toast } from 'sonner'
import { PROJECT, navLabel } from '@/app.config'
import { canonicalBaseUrl, runtimeOf } from '@/features/mcp/config'
import type { SettingsMap } from '@/features/settings/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { t } from '@/locale'
import { rich } from '@/ui/rich'

/** The saved value of a setting (what the server runs on), not the pending edit. */
const saved = (settings: SettingsMap, key: string) => { const state = settings[key]; return state && 'value' in state ? state.value : undefined }

/** What write access lets an AI app do: mentions notes only when the `notes` plugin is enabled. */
export const mcpWriteNotice = (notesOn = !PROJECT.disabled?.includes('notes')) => notesOn
  ? t('Aplikasi AI yang diberi izin tulis dapat membuat, mengubah, dan menghapus catatan pengguna, termasuk menerbitkannya. Hak akses akun pengguna tetap berlaku, dan pengaturan, kata sandi, peran, serta backup tidak bisa diubah lewat MCP.')
  : t('Aplikasi AI yang diberi izin tulis hanya dapat mengubah data pada fitur yang menyediakannya. Hak akses akun pengguna tetap berlaku, dan pengaturan, kata sandi, peran, serta backup tidak bisa diubah lewat MCP.')

/**
 * The guide under the MCP settings (docs/mcp/SPEC.md 8 and 10): the address to give an AI app, why MCP is not working
 * when the saved settings are incomplete, what pausing and revoking each do, and "Cabut semua koneksi".
 * It also offers the origin of the open page as the base URL. Only offered: the admin still saves it, because the
 * base URL is never derived from the request (SPEC 8).
 */
export default function McpGuide({ settings, off, baseUrlEdit, onUseBaseUrl }: {
  settings: SettingsMap
  /** "Aktifkan MCP" is off on the page (an unsaved edit counts): only "Cabut semua koneksi" stays, once MCP was set up. */
  off: boolean
  /** The pending edit of `mcp.baseUrl`: undefined when unchanged, null when reset to its default. */
  baseUrlEdit?: unknown
  /** Puts a value into the `mcp.baseUrl` field as an unsaved edit. */
  onUseBaseUrl: (url: string) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const enabled = saved(settings, 'mcp.enabled') === true
  const baseUrl = String(saved(settings, 'mcp.baseUrl') ?? '')
  const allowed = (saved(settings, 'mcp.allowedClients') as string[] | undefined) ?? []
  const runtime = runtimeOf({ enabled, baseUrl, allowedClients: allowed, access: saved(settings, 'mcp.access') === 'admin' ? 'admin' : 'user' })
  // Why the saved settings cannot run MCP, one reason each.
  const problems = [
    !baseUrl ? t('URL dasar belum diisi') : !canonicalBaseUrl(baseUrl) ? t('URL dasar tidak valid') : null,
    allowed.length === 0 ? t('belum ada klien yang diizinkan') : null,
  ].filter(Boolean)
  if (problems.length === 0) problems.push(t('klien yang dipilih hanya untuk pengembangan lokal, sedangkan URL dasar bukan localhost'))
  const pageOrigin = canonicalBaseUrl(window.location.origin)
  const shown = baseUrlEdit === undefined ? baseUrl : baseUrlEdit === null ? '' : String(baseUrlEdit)
  const suggest = pageOrigin && canonicalBaseUrl(shown) !== pageOrigin ? pageOrigin : null

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); toast.success(t('Alamat disalin.')) } catch { toast.error(t('Tidak bisa menyalin. Salin alamat secara manual.')) }
  }
  async function revokeAll() {
    const { revoked } = await request<{ revoked: number }>('/api/admin/mcp/revoke-all', 'POST')
    toast.success(revoked === 0 ? t('Tidak ada koneksi yang aktif.') : t('{revoked} koneksi dicabut.', { revoked }))
  }

  const revoke = <>
    <div><Button type="button" variant="outline" className="text-destructive hover:text-destructive" onClick={() => setConfirming(true)}><Unplug />{t('Cabut semua koneksi')}</Button></div>
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} destructive title={t('Cabut semua koneksi MCP?')}
      description={t('Setiap aplikasi AI yang terhubung ke akun siapa pun langsung berhenti bekerja, dan permintaan persetujuan yang tertunda dibatalkan. Tindakan ini tidak bisa dibatalkan.')} confirmLabel={t('Cabut semua')} onConfirm={revokeAll} />
  </>

  // Paused or never used: no guide. Revoking stays reachable once MCP was set up, since pausing keeps connections.
  if (off) return baseUrl ? <div className="text-sm">{revoke}</div> : null

  return <div className="grid gap-4 text-sm">
    {enabled && !runtime && <Alert variant="destructive" role="alert"><AlertDescription>
      {t('MCP diaktifkan, tetapi belum bisa dipakai: {problems}. Selama pengaturan tersimpan belum lengkap, semua permintaan MCP ditolak. Lengkapi pengaturan di bawah, lalu simpan.', { problems: problems.join(` ${t('dan')} `) })}
    </AlertDescription></Alert>}

    {runtime && <div className="space-y-1.5">
      <p className="font-medium">{t('Alamat untuk aplikasi AI')}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-md border bg-muted px-3 py-2">{runtime.resource}</code>
        <Button type="button" variant="outline" size="icon" aria-label={t('Salin alamat')} onClick={() => copy(runtime.resource)}><Copy /></Button>
      </div>
      <p className="text-muted-foreground">{t('Tempel alamat ini saat menambahkan konektor di Claude, ChatGPT, atau Gemini. Pengguna lalu menyetujui akses dengan akun mereka sendiri.')}</p>
    </div>}

    {suggest && <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-3 py-2">
      <p className="min-w-0 flex-1">{rich('Halaman ini dibuka di {url}.', { url: <code className="break-all">{suggest}</code> })}{baseUrl ? ` ${t('Mengganti URL dasar memutus semua koneksi yang ada.')}` : ''}</p>
      <Button type="button" variant="outline" size="sm" onClick={() => onUseBaseUrl(suggest)}><Link />{t('Pakai sebagai URL dasar')}</Button>
    </div>}

    <div className="space-y-2 text-muted-foreground">
      <p><span className="font-medium text-foreground">{t('Menjeda.')}</span> {t('Matikan "Aktifkan MCP" lalu simpan. Semua akses berhenti, tetapi koneksi tetap tersimpan dan berlaku lagi saat Anda mengaktifkannya kembali.')}</p>
      <p><span className="font-medium text-foreground">{t('Memutus.')}</span> {t('"Cabut semua koneksi" mengakhiri setiap koneksi semua pengguna secara permanen. Pengguna harus menyetujui ulang dari awal. Mengubah URL dasar atau daftar klien juga memutus semuanya.')}</p>
      <p><span className="font-medium text-foreground">{t('Coding agent.')}</span> {t('Pilih Coding agent di daftar klien yang diizinkan untuk mengaktifkan koneksi OAuth dan token akses manual.')}</p>
      <p><span className="font-medium text-foreground">{t('Token akses manual.')}</span> {t('Jika Coding agent diizinkan, pengguna dapat membuat token dengan tombol "Buat token" di halaman {mcp}. Pengguna memilih masa berlakunya: 7 sampai 90 hari, atau 1 tahun untuk token yang hanya membaca. Token tidak dapat diperbarui, dan dapat dicabut. Jaga token seperti kata sandi.', { mcp: navLabel('/app/mcp', t('Koneksi MCP')) })}</p>
      <p><span className="font-medium text-foreground">{t('Izin tulis.')}</span> {mcpWriteNotice()}</p>
    </div>

    {revoke}
  </div>
}
