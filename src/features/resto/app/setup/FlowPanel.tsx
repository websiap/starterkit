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

export const FLOW_OPTIONS: Record<keyof OutletFlow, { label: string; on: string; off: string }> = {
  twoStepKitchen: {
    label: 'Dapur dua langkah',
    on: 'Dapur menekan Mulai saat mulai memasak, lalu Siap saat selesai.',
    off: 'Dapur cukup menekan Selesai sekali saat pesanan siap.',
  },
  waiterScreen: {
    label: 'Pakai layar pelayan',
    on: 'Pesanan siap muncul di layar pelayan sampai ditandai diantar.',
    off: 'Pesanan yang selesai dari dapur langsung dianggap diantar.',
  },
  autoClose: {
    label: 'Tutup nota otomatis',
    on: 'Nota tertutup sendiri begitu lunas dan semua pesanan diantar; mejanya kosong lagi.',
    off: 'Kasir atau pelayan menutup nota dan melepas meja sendiri.',
  },
}

/** One sentence of what a dine-in order goes through with these options. */
export function flowSummary(flow: OutletFlow) {
  const kitchen = flow.twoStepKitchen ? 'dapur Mulai → Siap' : 'dapur Selesai'
  const waiter = flow.waiterScreen ? ' → pelayan antar' : ''
  const close = flow.autoClose ? ' (nota tertutup otomatis)' : ' → tutup nota'
  return `Pesan → Simpan → ${kitchen}${waiter} → Bayar${close}`
}

/** Shared hook for reading and toggling an outlet's flow options. */
export function useOutletFlow(outletId: number) {
  const url = `/api/resto/outlets/${outletId}`
  const outlet = useQuery<{ outlet: OutletDetail }>({ queryKey: [url] })
  const [busy, setBusy] = useState<keyof OutletFlow | null>(null)

  async function toggle(key: keyof OutletFlow, value: boolean) {
    setBusy(key)
    try {
      await request(`${url}/flow`, 'PUT', { [key]: value })
      toast.success('Pengaturan disimpan.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan pengaturan.')
    } finally {
      setBusy(null)
      void queryClient.invalidateQueries()
    }
  }

  return { outlet, flow: outlet.data?.outlet.flow, busy, toggle }
}

/** Single flow switch card, reusable in Layar dapur, Layar pelayan, and Pengaturan → Meja. */
export function FlowOptionCard({ outletId, option }: { outletId: number; option: keyof OutletFlow }) {
  const { outlet, flow, busy, toggle } = useOutletFlow(outletId)
  const meta = FLOW_OPTIONS[option]
  if (outlet.isPending) return <Skeleton className="h-20 max-w-xl" />
  if (outlet.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{outlet.error.message}</AlertDescription></Alert>
  if (!flow) return null
  return <div className="flex max-w-xl items-start justify-between gap-4 rounded-lg border p-3.5">
    <div className="space-y-1">
      <Label htmlFor={`flow-${option}`}>{meta.label}</Label>
      <p id={`flow-${option}-hint`} className="text-sm text-muted-foreground">{flow[option] ? meta.on : meta.off}</p>
    </div>
    <Switch
      id={`flow-${option}`}
      aria-describedby={`flow-${option}-hint`}
      checked={flow[option]}
      disabled={busy !== null}
      onCheckedChange={(value) => void toggle(option, value)}
    />
  </div>
}

/** All three flow options together (kept for any direct caller). */
export default function FlowPanel({ outletId, hideHeading = false }: { outletId: number; hideHeading?: boolean }) {
  const { outlet, flow, busy, toggle } = useOutletFlow(outletId)
  return <section className="space-y-3" aria-labelledby={hideHeading ? undefined : 'flow-title'}>
    <div className="space-y-1">
      {!hideHeading && <h2 id="flow-title" className="text-lg font-semibold">Alur pesanan</h2>}
      <p className="text-sm text-muted-foreground">Atur berapa langkah yang dilalui pesanan di outlet ini. Matikan yang tidak dipakai agar pekerjaan lebih cepat.</p>
    </div>
    {outlet.isPending && <Skeleton className="h-32 w-full" />}
    {outlet.isError && <Alert variant="destructive" role="alert"><AlertDescription>{outlet.error.message}</AlertDescription></Alert>}
    {flow && <div className="grid max-w-xl gap-4">
      {(['twoStepKitchen', 'waiterScreen', 'autoClose'] as const).map((key) => {
        const o = FLOW_OPTIONS[key]
        return <div key={key} className="flex items-start justify-between gap-4 rounded-lg border p-3">
          <div className="space-y-1">
            <Label htmlFor={`flow-${key}`}>{o.label}</Label>
            <p id={`flow-${key}-hint`} className="text-sm text-muted-foreground">{flow[key] ? o.on : o.off}</p>
          </div>
          <Switch id={`flow-${key}`} aria-describedby={`flow-${key}-hint`} checked={flow[key]} disabled={busy !== null} onCheckedChange={(value) => void toggle(key, value)} />
        </div>
      })}
      <p className="rounded-lg bg-muted p-3 text-sm"><span className="font-medium">Alur saat ini:</span> {flowSummary(flow)}</p>
    </div>}
  </section>
}
