/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Send, Settings } from 'lucide-react'
import { toast } from 'sonner'
import { KIND_LABELS, type AlertsOverview, type AlertStatus } from '@/features/alerts/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

const dateTime = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

const STATUS: Record<AlertStatus, { label: string; variant: 'success' | 'destructive' | 'secondary' }> = {
  sent: { label: 'Terkirim', variant: 'success' },
  failed: { label: 'Gagal', variant: 'destructive' },
  off: { label: 'Tidak dikirim', variant: 'secondary' },
}

export default function AlertsPage() {
  const queryClient = useQueryClient()
  const { data, error } = useQuery<AlertsOverview>({ queryKey: ['/api/admin/alerts'], refetchInterval: 30_000 })
  const [sending, setSending] = useState(false)

  async function sendTest() {
    setSending(true)
    try {
      await request('/api/admin/alerts/test', 'POST')
      toast.success('Pesan tes terkirim. Periksa chat Telegram.')
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Gagal mengirim pesan tes.')
    } finally {
      setSending(false)
      void queryClient.invalidateQueries({ queryKey: ['/api/admin/alerts'] })
    }
  }

  return <div className="space-y-6">
    <PageHeader title="Peringatan" description="Kabar ke Telegram saat agent sebuah server terputus lebih dari 2 menit, dan saat tersambung lagi."
      actions={<>
        <Button variant="outline" asChild><Link to="/admin/settings"><Settings />Pengaturan</Link></Button>
        <Button onClick={() => void sendTest()} disabled={sending || !data?.ready}><Send />{sending ? 'Mengirim…' : 'Kirim pesan tes'}</Button>
      </>} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {data && !data.ready && <Alert role="status"><AlertDescription>
      <p>Telegram belum diatur. Buat bot lewat @BotFather, masukkan bot ke chat tujuan, lalu isi token bot dan chat id di Pengaturan, bagian "Peringatan Telegram".</p>
    </AlertDescription></Alert>}
    {data?.ready && !data.enabled && <Alert role="status"><AlertDescription>
      <p>Telegram sudah diatur, tetapi peringatan belum dinyalakan. Nyalakan "Kirim peringatan" di Pengaturan.</p>
    </AlertDescription></Alert>}
    <Card>
      <CardHeader><CardTitle>Catatan peringatan</CardTitle></CardHeader>
      <CardContent>
        {!data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat…</p>}
        {data?.log.length === 0 && <p className="text-sm text-muted-foreground">Belum ada peringatan.</p>}
        {!!data?.log.length && <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr><th className="py-2 pr-4 font-medium">Waktu</th><th className="py-2 pr-4 font-medium">Kejadian</th><th className="py-2 pr-4 font-medium">Server</th><th className="py-2 font-medium">Telegram</th></tr>
            </thead>
            <tbody className="divide-y">
              {data.log.map((entry) => <tr key={entry.id}>
                <td className="py-2 pr-4 whitespace-nowrap">{dateTime.format(new Date(entry.created_at))}</td>
                <td className="py-2 pr-4">{KIND_LABELS[entry.kind]}</td>
                <td className="py-2 pr-4">{entry.server_id === null ? '-' : <Link className="hover:text-primary hover:underline" to={`/app/servers/${entry.server_id}`}>{entry.server_name ?? `#${entry.server_id}`}</Link>}</td>
                <td className="py-2">
                  <Badge variant={STATUS[entry.status].variant}>{STATUS[entry.status].label}</Badge>
                  {entry.error && <span className="ml-2 text-xs text-muted-foreground">{entry.error}</span>}
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>}
      </CardContent>
    </Card>
  </div>
}
