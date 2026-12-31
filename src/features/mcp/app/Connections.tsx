/** @jsxImportSource react */
import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { KeyRound, Plug, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { McpConnection, McpListing } from '@/features/mcp/contract'
import { navLabel, roleLabel, you } from '@/app.config'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, type Workspace } from '@/ui/shared'
import { LOCALE, t } from '@/locale'
import { CopyText } from './CopyText'
import { InstallGuide } from './InstallGuide'
import { ManualToken } from './ManualToken'

const ENDPOINT = '/api/mcp/connections'

const when = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const time = (iso: string) => when.format(new Date(iso))

function scopeLabel(connection: McpConnection) {
  return connection.scopes.includes('mcp:write') ? (connection.scopes.includes('mcp:read') ? t('Baca dan tulis') : t('Tulis')) : t('Baca')
}

export default function Connections() {
  const { data, error } = useQuery<McpListing>({ queryKey: [ENDPOINT] })
  const [revoking, setRevoking] = useState<McpConnection | null>(null)
  const [confirming, setConfirming] = useState(false)
  const { user } = useOutletContext<Workspace>()
  const [creating, setCreating] = useState(false)
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  const createToken = (from: HTMLElement) => { setOpener(from); setCreating(true) }

  async function revoke(connection: McpConnection) {
    await request(`${ENDPOINT}/${connection.id}`, 'DELETE')
    toast.success(t('Akses {client} dicabut.', { client: connection.client }))
  }

  return <div className="max-w-3xl space-y-6">
    <PageHeader title={t('Koneksi MCP')} description={you('Aplikasi AI yang Anda izinkan bertindak atas nama akun ini. Hak akses akun Anda tetap berlaku, dan Anda bisa mencabut akses kapan saja.', 'Aplikasi AI yang kamu izinkan bertindak atas nama akun ini. Hak akses akunmu tetap berlaku, dan kamu bisa mencabut akses kapan saja.')}
      actions={data?.canCreateToken && <Button type="button" onClick={event => createToken(event.currentTarget)}><KeyRound />{t('Buat token')}</Button>} />
    {/* MCP is on and open to every admin, so for an admin only the missing Coding agent takes the button away. */}
    {data?.endpoint && !data.canCreateToken && user.role === 'admin' && <p className="text-sm text-muted-foreground">{t('Untuk membuat token akses manual, izinkan Coding agent di {settings}, bagian Akses MCP.', { settings: navLabel('/admin/settings', t('Pengaturan')) })}</p>}

    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <div className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>}

    {data && !data.endpoint && <Alert role="status"><AlertDescription>
      {t('Akses MCP sedang tidak aktif di situs ini, jadi aplikasi AI tidak bisa memakai koneksi di bawah. Koneksi tetap tersimpan, dan berlaku lagi saat {admin} mengaktifkannya.', { admin: roleLabel('admin') })} {you('Anda tetap bisa mencabutnya.', 'Kamu tetap bisa mencabutnya.')}
    </AlertDescription></Alert>}

    {data?.endpoint && <>
      <Card><CardContent className="space-y-3">
        <div className="space-y-1"><h2 className="font-medium">{t('Alamat MCP')}</h2><p className="text-sm text-muted-foreground">{t('Gunakan alamat ini untuk menghubungkan aplikasi AI.')}</p></div>
        <CopyText text={data.endpoint} label={t('Salin alamat')} />
      </CardContent></Card>
      {/* No app at all: MCP is open to admins only, and this account is not one. */}
      {data.clients?.length === 0 && <Alert role="status"><AlertDescription>{t('Di situs ini hanya {admin} yang bisa menghubungkan aplikasi AI.', { admin: roleLabel('admin') })}</AlertDescription></Alert>}
      <InstallGuide clients={data.clients ?? []} endpoint={data.endpoint} onCreateToken={data.canCreateToken ? createToken : undefined} />
      <ManualToken open={creating} onOpenChange={setCreating} opener={opener} endpoint={data.endpoint} time={time} />
    </>}

    {data && data.connections.length === 0 && <EmptyState icon={Plug} title={t('Belum ada aplikasi yang terhubung')}
      description={data.endpoint ? t('Aplikasi yang terhubung muncul di sini.') : you('Setelah {admin} mengaktifkan MCP, aplikasi yang Anda izinkan muncul di sini.', 'Setelah {admin} mengaktifkan MCP, aplikasi yang kamu izinkan muncul di sini.', { admin: roleLabel('admin') })} />}

    {data && data.connections.length > 0 && <ul className="space-y-3">
      {data.connections.map((connection) => <li key={connection.id}><Card><CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate font-medium">{connection.client}</h2>
            <Badge variant={connection.scopes.includes('mcp:write') ? 'default' : 'secondary'}>{scopeLabel(connection)}</Badge>
            {connection.manual && <Badge variant="outline">{t('Token akses manual')}</Badge>}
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

    <ConfirmDialog open={confirming} onOpenChange={setConfirming} destructive
      title={t('Cabut akses {client}?', { client: revoking?.client ?? '' })}
      description={revoking?.manual ? t('Token ini langsung berhenti bekerja. Buat token baru untuk menghubungkan kembali.') : you('Aplikasi ini langsung berhenti bisa memakai akun Anda. Untuk menghubungkannya lagi, Anda perlu menyetujui permintaan akses dari awal.', 'Aplikasi ini langsung berhenti bisa memakai akunmu. Untuk menghubungkannya lagi, kamu perlu menyetujui permintaan akses dari awal.')}
      confirmLabel={t('Cabut akses')} onConfirm={() => revoking && revoke(revoking)} />
  </div>
}
