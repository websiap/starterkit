/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, Plug, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { McpConnection } from '@/features/mcp/contract'
import { you } from '@/app.config'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { LOCALE, t } from '@/locale'
import { rich } from '@/ui/rich'

const ENDPOINT = '/api/mcp/connections'
type Listing = { connections: McpConnection[]; endpoint: string | null; canCreateToken: boolean }
type TokenScope = 'mcp:read' | 'mcp:read mcp:write'

const when = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const time = (iso: string) => when.format(new Date(iso))

function scopeLabel(connection: McpConnection) {
  return connection.scopes.includes('mcp:write') ? (connection.scopes.includes('mcp:read') ? t('Baca dan tulis') : t('Tulis')) : t('Baca')
}

export default function Connections() {
  const { data, error } = useQuery<Listing>({ queryKey: [ENDPOINT] })
  const [revoking, setRevoking] = useState<McpConnection | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [scope, setScope] = useState<TokenScope>('mcp:read')
  const [creating, setCreating] = useState(false)
  const [issued, setIssued] = useState<{ token: string; expires_at: string; scope: TokenScope } | null>(null)

  async function revoke(connection: McpConnection) {
    await request(`${ENDPOINT}/${connection.id}`, 'DELETE')
    toast.success(t('Akses {client} dicabut.', { client: connection.client }))
  }

  async function createToken() {
    setCreating(true)
    try {
      const result = await request<{ token: string; expires_at: string }>(ENDPOINT, 'POST', { scope })
      setIssued({ ...result, scope })
    } catch (error) { toast.error(error instanceof Error ? error.message : t('Gagal. Coba lagi.')) }
    finally { setCreating(false) }
  }

  async function copyToken() {
    if (!issued) return
    try { await navigator.clipboard.writeText(issued.token); toast.success(t('Token disalin.')) }
    catch { toast.error(t('Tidak bisa menyalin. Salin token secara manual.')) }
  }

  function closeToken(open: boolean) {
    if (!open) setIssued(null)
  }

  return <div className="max-w-3xl space-y-6">
    <PageHeader title={t('Koneksi MCP')} description={you('Aplikasi AI yang Anda izinkan bertindak atas nama akun ini. Hak akses akun Anda tetap berlaku, dan Anda bisa mencabut akses kapan saja.', 'Aplikasi AI yang kamu izinkan bertindak atas nama akun ini. Hak akses akunmu tetap berlaku, dan kamu bisa mencabut akses kapan saja.')} />

    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <div className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>}

    {data && !data.endpoint && <Alert role="status"><AlertDescription>
      {t('Akses MCP sedang tidak aktif di situs ini, jadi aplikasi AI tidak bisa memakai koneksi di bawah. Koneksi tetap tersimpan, dan berlaku lagi saat admin mengaktifkannya.')} {you('Anda tetap bisa mencabutnya.', 'Kamu tetap bisa mencabutnya.')}
    </AlertDescription></Alert>}

    {data?.endpoint && <Card><CardContent className="space-y-3 pt-6">
      <div className="space-y-1"><h2 className="font-medium">{t('Alamat MCP')}</h2><p className="text-sm text-muted-foreground">{t('Gunakan alamat ini untuk menghubungkan aplikasi AI.')}</p></div>
      <code className="block break-all rounded bg-muted px-3 py-2 text-sm">{data.endpoint}</code>
      {data.canCreateToken && <div className="space-y-3 border-t pt-3">
        <div><h3 className="font-medium">{t('Token akses manual')}</h3><p className="text-sm text-muted-foreground">{t('Buat token untuk klien yang tidak mendukung alur persetujuan MCP. Token berlaku selama 30 hari dan tidak dapat diperbarui.')}</p></div>
        <fieldset disabled={creating} className="space-y-2"><legend className="text-sm font-medium">{t('Izin token')}</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="mcp-token-scope" value="mcp:read" checked={scope === 'mcp:read'} onChange={() => setScope('mcp:read')} />{t('Hanya baca (disarankan)')}</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="mcp-token-scope" value="mcp:read mcp:write" checked={scope === 'mcp:read mcp:write'} onChange={() => setScope('mcp:read mcp:write')} />{t('Baca dan tulis')}</label>
        </fieldset>
        <Button type="button" disabled={creating} onClick={createToken}>{creating ? t('Membuat token…') : t('Buat token')}</Button>
      </div>}
    </CardContent></Card>}

    {data && data.connections.length === 0 && <EmptyState icon={Plug} title={t('Belum ada aplikasi yang terhubung')}
      description={data.endpoint ? t('Hubungkan aplikasi AI dengan alamat MCP di atas.') : you('Setelah admin mengaktifkan MCP, aplikasi yang Anda izinkan muncul di sini.', 'Setelah admin mengaktifkan MCP, aplikasi yang kamu izinkan muncul di sini.')} />}

    {data && data.connections.length > 0 && <ul className="space-y-3">
      {data.connections.map((connection) => <li key={connection.id}><Card><CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate font-medium">{connection.client}</h2>
            <Badge variant={connection.scopes.includes('mcp:write') ? 'default' : 'secondary'}>{scopeLabel(connection)}</Badge>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{connection.manual ? t('Dibuat') : t('Disetujui')}</dt><dd>{time(connection.created_at)}</dd>
            {!connection.manual && <><dt className="text-muted-foreground">{t('Terakhir diperbarui')}</dt><dd>{time(connection.last_refreshed_at)}</dd></>}
            <dt className="text-muted-foreground">{t('Berlaku sampai')}</dt><dd>{time(connection.expires_at)}</dd>
          </dl>
        </div>
        <Button type="button" variant="outline" className="shrink-0 self-start text-destructive hover:text-destructive" onClick={() => { setRevoking(connection); setConfirming(true) }}><Trash2 />{t('Cabut akses')}</Button>
      </CardContent></Card></li>)}
    </ul>}

    <Dialog open={!!issued} onOpenChange={closeToken}><DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
      <DialogHeader><DialogTitle>{t('Token akses MCP')}</DialogTitle><DialogDescription>{t('Salin token ini sekarang. Token hanya ditampilkan sekali; jika hilang, cabut token lalu buat yang baru.')}</DialogDescription></DialogHeader>
      {issued && <div className="space-y-3"><code className="block max-h-40 overflow-auto break-all rounded bg-muted p-3 text-sm">{issued.token}</code>
        <p className="text-sm">{t('Dalam konfigurasi klien, kirim header Authorization: Bearer <token>. Ganti <token> dengan nilai yang disalin.')}</p>
        <p className="text-sm text-muted-foreground">{rich('Izin: {scope}. Berlaku sampai {date}. Jangan bagikan token ini; siapa pun yang memilikinya dapat bertindak dengan izin tersebut.', { scope: <strong>{issued.scope === 'mcp:read' ? t('Baca') : t('Baca dan tulis')}</strong>, date: <strong>{time(issued.expires_at)}</strong> })}</p>
        <Button type="button" onClick={copyToken}><Copy />{t('Salin token')}</Button>
      </div>}
    </DialogContent></Dialog>

    <ConfirmDialog open={confirming} onOpenChange={setConfirming} destructive
      title={t('Cabut akses {client}?', { client: revoking?.client ?? '' })}
      description={revoking?.manual ? t('Token ini langsung berhenti bekerja. Buat token baru untuk menghubungkan kembali.') : you('Aplikasi ini langsung berhenti bisa memakai akun Anda. Untuk menghubungkannya lagi, Anda perlu menyetujui permintaan akses dari awal.', 'Aplikasi ini langsung berhenti bisa memakai akunmu. Untuk menghubungkannya lagi, kamu perlu menyetujui permintaan akses dari awal.')}
      confirmLabel={t('Cabut akses')} onConfirm={() => revoking && revoke(revoking)} />
  </div>
}
