/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { queryClient, request } from '@/ui/shared'
import type { OutletDetail, OutletFlow } from '../../contract'

const OPTIONS: { key: keyof OutletFlow; label: string; on: string; off: string }[] = [
  { key: 'twoStepKitchen', label: 'Dapur dua langkah', on: 'Dapur menekan Mulai, lalu Siap.', off: 'Dapur cukup menekan Selesai sekali.' },
  { key: 'waiterScreen', label: 'Pakai layar pelayan', on: 'Pesanan siap muncul di layar pelayan sampai ditandai diantar.', off: 'Pesanan yang selesai dari dapur langsung dianggap diantar.' },
  { key: 'autoClose', label: 'Tutup nota otomatis', on: 'Nota tertutup sendiri begitu lunas dan semua pesanan diantar; mejanya kosong lagi.', off: 'Kasir atau pelayan menutup nota dan melepas meja sendiri.' },
]

/** One sentence of what a dine-in order goes through with these options. */
function summary(flow: OutletFlow) {
  const kitchen = flow.twoStepKitchen ? 'dapur Mulai → Siap' : 'dapur Selesai'
  const waiter = flow.waiterScreen ? ' → pelayan antar' : ''
  const close = flow.autoClose ? ' (nota tertutup otomatis)' : ' → tutup nota'
  return `Pesan → Simpan → ${kitchen}${waiter} → Bayar${close}`
}

/** "Alur pesanan": which steps people perform at this outlet. Each switch saves at once. */
export default function FlowPanel({ outletId }: { outletId: number }) {
  const url = `/api/resto/outlets/${outletId}`
  const outlet = useQuery<{ outlet: OutletDetail }>({ queryKey: [url] })
  const [busy, setBusy] = useState<keyof OutletFlow | null>(null)
  async function change(key: keyof OutletFlow, value: boolean) {
    setBusy(key)
    try { await request(`${url}/flow`, 'PUT', { [key]: value }); toast.success('Alur pesanan disimpan.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan alur pesanan.') }
    finally { setBusy(null); void queryClient.invalidateQueries() }
  }
  const flow = outlet.data?.outlet.flow
  return <section className="space-y-3" aria-labelledby="flow-title">
    <div className="space-y-1"><h2 id="flow-title" className="text-lg font-semibold">Alur pesanan</h2><p className="text-sm text-muted-foreground">Atur berapa langkah yang dilalui pesanan di outlet ini. Matikan yang tidak dipakai agar pekerjaan lebih cepat.</p></div>
    {outlet.isPending && <Skeleton className="h-32 w-full" />}
    {outlet.isError && <Alert variant="destructive" role="alert"><AlertDescription>{outlet.error.message}</AlertDescription></Alert>}
    {flow && <div className="grid max-w-xl gap-4">
      {OPTIONS.map((o) => <div key={o.key} className="flex items-start justify-between gap-4 rounded-lg border p-3">
        <div className="space-y-1">
          <Label htmlFor={`flow-${o.key}`}>{o.label}</Label>
          <p id={`flow-${o.key}-hint`} className="text-sm text-muted-foreground">{flow[o.key] ? o.on : o.off}</p>
        </div>
        <Switch id={`flow-${o.key}`} aria-describedby={`flow-${o.key}-hint`} checked={flow[o.key]} disabled={busy !== null} onCheckedChange={(value) => void change(o.key, value)} />
      </div>)}
      <p className="rounded-lg bg-muted p-3 text-sm"><span className="font-medium">Alur saat ini:</span> {summary(flow)}</p>
    </div>}
  </section>
}
