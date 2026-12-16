/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plug, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { McpConnection } from '@/features/mcp/contract'
import { you } from '@/app.config'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { LOCALE, t } from '@/locale'
import { rich } from '@/ui/rich'

const ENDPOINT = '/api/mcp/connections'
type Listing = { connections: McpConnection[]; endpoint: string | null }

const when = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const time = (iso: string) => when.format(new Date(iso))

const SCOPE_LABEL = { 'mcp:read': t('Baca'), 'mcp:write': t('Baca dan tulis') } as const

/** What the access does, in the words of the consent page. A grant with write also reads, so one badge says it. */
const scopeOf = (connection: McpConnection) => connection.scopes.includes('mcp:write') ? 'mcp:write' : 'mcp:read'

export default function Connections() {
  const { data, error } = useQuery<Listing>({ queryKey: [ENDPOINT] })
  // `revoking` stays set while the dialog fades out, so its title does not change as it closes.
  const [revoking, setRevoking] = useState<McpConnection | null>(null)
  const [confirming, setConfirming] = useState(false)

  async function revoke(connection: McpConnection) {
    await request(`${ENDPOINT}/${connection.id}`, 'DELETE')
    toast.success(t('Akses {client} dicabut.', { client: connection.client }))
  }

  return <div className="max-w-3xl space-y-6">
    <PageHeader title={t('Koneksi MCP')} description={you('Aplikasi AI yang Anda izinkan bertindak atas nama akun ini. Hak akses akun Anda tetap berlaku, dan Anda bisa mencabut akses kapan saja.', 'Aplikasi AI yang kamu izinkan bertindak atas nama akun ini. Hak akses akunmu tetap berlaku, dan kamu bisa mencabut akses kapan saja.')} />

    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <div className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>}

    {data && !data.endpoint && <Alert role="status"><AlertDescription>
      {t('Akses MCP sedang tidak aktif di situs ini, jadi aplikasi AI tidak bisa memakai koneksi di bawah. Koneksi tetap tersimpan, dan berlaku lagi saat admin mengaktifkannya.')} {you('Anda tetap bisa mencabutnya.', 'Kamu tetap bisa mencabutnya.')}
    </AlertDescription></Alert>}

    {data && data.connections.length === 0 && <EmptyState icon={Plug} title={t('Belum ada aplikasi yang terhubung')}
      description={data.endpoint ? rich(you('Tambahkan konektor di aplikasi AI Anda dengan alamat {url}, lalu setujui permintaan akses di sini.', 'Tambahkan konektor di aplikasi AImu dengan alamat {url}, lalu setujui permintaan akses di sini.'), { url: <code className="[overflow-wrap:anywhere] rounded bg-muted px-1.5 py-0.5 text-foreground">{data.endpoint}</code> }) : you('Setelah admin mengaktifkan MCP, aplikasi yang Anda izinkan muncul di sini.', 'Setelah admin mengaktifkan MCP, aplikasi yang kamu izinkan muncul di sini.')} />}

    {data && data.connections.length > 0 && <ul className="space-y-3">
      {data.connections.map((connection) => <li key={connection.id}><Card><CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate font-medium">{connection.client}</h2>
            <Badge variant={scopeOf(connection) === 'mcp:write' ? 'default' : 'secondary'}>{SCOPE_LABEL[scopeOf(connection)]}</Badge>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{t('Disetujui')}</dt><dd>{time(connection.created_at)}</dd>
            <dt className="text-muted-foreground">{t('Terakhir diperbarui')}</dt><dd>{time(connection.last_refreshed_at)}</dd>
            <dt className="text-muted-foreground">{t('Berlaku sampai')}</dt><dd>{time(connection.expires_at)}</dd>
          </dl>
        </div>
        <Button type="button" variant="outline" className="shrink-0 self-start text-destructive hover:text-destructive" onClick={() => { setRevoking(connection); setConfirming(true) }}><Trash2 />{t('Cabut akses')}</Button>
      </CardContent></Card></li>)}
    </ul>}

    <ConfirmDialog open={confirming} onOpenChange={setConfirming} destructive
      title={t('Cabut akses {client}?', { client: revoking?.client ?? '' })}
      description={you('Aplikasi ini langsung berhenti bisa memakai akun Anda. Untuk menghubungkannya lagi, Anda perlu menyetujui permintaan akses dari awal.', 'Aplikasi ini langsung berhenti bisa memakai akunmu. Untuk menghubungkannya lagi, kamu perlu menyetujui permintaan akses dari awal.')}
      confirmLabel={t('Cabut akses')} onConfirm={() => revoking && revoke(revoking)} />
  </div>
}
