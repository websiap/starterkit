/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Volume2, VolumeX } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import type { ItemStatus, KitchenQueue, QueueItem } from '../../contract'
import OutletGate from '../OutletGate'
import { SERVICE_TYPE_LABELS } from '../cashier/labels'
import Freshness from './Freshness'
import { useFallbackInterval } from '../live'
import { advanceItems, timeOf } from './status'

// One card per bill and station: everything one kitchen makes for one order, finished with one tap (or started and
// finished with two when the outlet keeps the two-step kitchen). Age cues are words as well as colors.

type KitchenCard = { key: string; billNumber: string; serviceType: QueueItem['serviceType']; tableLabel: string | null; customerName: string; stationName: string | null; sentAt: string | null; items: QueueItem[] }

/** Minutes after which a card reads "lama" and then "terlambat" (SPEC, kitchen screen). */
const LATE = [10, 20] as const
const MUTE_KEY = 'resto.kitchen.muted'

function cardsOf(items: QueueItem[]): KitchenCard[] {
  const cards = new Map<string, KitchenCard>()
  for (const i of items) { // already oldest first
    const key = `${i.billId}:${i.stationId ?? 0}`
    let card = cards.get(key)
    if (!card) cards.set(key, card = { key, billNumber: i.billNumber, serviceType: i.serviceType, tableLabel: i.tableLabel, customerName: i.customerName, stationName: i.stationName, sentAt: i.sentAt, items: [] })
    card.items.push(i)
  }
  return [...cards.values()]
}

const where = (c: KitchenCard) => c.serviceType === 'TAKEAWAY' ? SERVICE_TYPE_LABELS.TAKEAWAY : c.tableLabel ? `Meja ${c.tableLabel}` : 'Tanpa meja'
const minutesSince = (iso: string | null, now: number) => iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000)) : 0

function Age({ sentAt, now }: { sentAt: string | null; now: number }) {
  const minutes = minutesSince(sentAt, now)
  if (minutes >= LATE[1]) return <Badge variant="destructive">Terlambat · {minutes} menit</Badge>
  if (minutes >= LATE[0]) return <Badge className="bg-amber-500 text-white hover:bg-amber-500">Lama · {minutes} menit</Badge>
  return <span className="text-xs text-muted-foreground">{minutes} menit · masuk {timeOf(sentAt)}</span>
}

/** What the card's button does: one Selesai, or Mulai for new lines then Siap. */
function action(card: KitchenCard, twoStep: boolean): { to: ItemStatus; label: string; items: QueueItem[] } {
  if (!twoStep) return { to: 'READY', label: 'Selesai', items: card.items }
  const fresh = card.items.filter((i) => i.status === 'SENT')
  return fresh.length ? { to: 'IN_PREP', label: 'Mulai', items: fresh } : { to: 'READY', label: 'Siap', items: card.items }
}

function Card({ card, twoStep, now, busy, run }: { card: KitchenCard; twoStep: boolean; now: number; busy: boolean; run: (card: KitchenCard, to: ItemStatus, items: QueueItem[]) => void }) {
  const next = action(card, twoStep)
  return <li className="flex flex-col gap-3 rounded-lg border p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-lg font-semibold">{where(card)}{card.customerName ? ` · ${card.customerName}` : ''}</span>
      <Age sentAt={card.sentAt} now={now} />
    </div>
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span className="font-mono">{card.billNumber}</span>{card.stationName && <Badge variant="secondary">{card.stationName}</Badge>}</div>
    <ul className="space-y-2">
      {card.items.map((i) => <li key={i.id}>
        <div className="text-xl font-semibold">{i.qty} × {i.name}{twoStep && i.status === 'IN_PREP' && <span className="ml-2 text-sm font-normal text-muted-foreground">(sedang dibuat)</span>}</div>
        {i.modifiers.length > 0 && <div className="text-sm">{i.modifiers.join(', ')}</div>}
        {i.note && <div className="text-sm font-medium">Catatan: {i.note}</div>}
      </li>)}
    </ul>
    <Button className="mt-auto h-12 w-full text-base" disabled={busy} onClick={() => run(card, next.to, next.items)}>{busy ? 'Memproses…' : next.label}</Button>
  </li>
}

/** A short beep when a new card arrives, unless this device muted it. */
function useNewCardSound(keys: string | undefined, muted: boolean) {
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (keys === undefined) return
    const now = new Set(keys ? keys.split(',') : [])
    const fresh = seen.current !== null && [...now].some((k) => !seen.current!.has(k))
    seen.current = now
    if (!fresh || muted) return
    try {
      const audio = new AudioContext()
      const tone = audio.createOscillator()
      const gain = audio.createGain()
      tone.frequency.value = 880
      gain.gain.setValueAtTime(0.2, audio.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.4)
      tone.connect(gain).connect(audio.destination)
      tone.onended = () => void audio.close()
      tone.start()
      tone.stop(audio.currentTime + 0.4)
    } catch { /* no audio on this device */ }
  }, [keys, muted])
}

export function KitchenBoard({ outletId, hideHeading = false }: { outletId: number; hideHeading?: boolean }) {
  const poll = useFallbackInterval()
  const [station, setStation] = useState<number | null>(null)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [muted, setMuted] = useState(() => localStorage.getItem(MUTE_KEY) === '1')
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(timer) }, [])
  const url = `/api/resto/outlets/${outletId}/queue${station === null ? '' : `?stationId=${station}`}`
  const queue = useQuery<KitchenQueue>({ queryKey: [url], refetchInterval: poll })
  const cards = queue.data ? cardsOf(queue.data.items) : undefined
  useNewCardSound(cards?.map((c) => c.key).join(','), muted)
  const twoStep = queue.data?.twoStepKitchen ?? false

  const run = async (card: KitchenCard, to: ItemStatus, items: QueueItem[]) => {
    setBusy((b) => new Set(b).add(card.key))
    try { await advanceItems(outletId, items, to); toast.success(to === 'IN_PREP' ? `${where(card)}: mulai dibuat.` : `${where(card)}: selesai.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mengubah status.') }
    finally { setBusy((b) => { const n = new Set(b); n.delete(card.key); return n }); setNow(Date.now()) }
  }
  const toggleSound = () => setMuted((m) => { localStorage.setItem(MUTE_KEY, m ? '0' : '1'); return !m })
  const stations = queue.data?.stations ?? []
  const columns = twoStep
    ? [{ id: 'new', title: 'Baru masuk', cards: cards?.filter((c) => c.items.some((i) => i.status === 'SENT')) ?? [] }, { id: 'prep', title: 'Sedang dibuat', cards: cards?.filter((c) => c.items.every((i) => i.status === 'IN_PREP')) ?? [] }]
    : [{ id: 'all', title: 'Pesanan', cards: cards ?? [] }]

  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="space-y-1">
        {!hideHeading && <h1 className="text-2xl font-semibold tracking-tight">Dapur</h1>}
        <p className="text-sm text-muted-foreground">Satu kartu per pesanan, yang paling lama di atas. {twoStep ? 'Tekan Mulai saat mulai dibuat, lalu Siap.' : 'Tekan Selesai saat pesanan siap.'}</p>
      </div>
      <Button variant="outline" size="sm" onClick={toggleSound} aria-pressed={!muted}>{muted ? <VolumeX /> : <Volume2 />}{muted ? 'Suara mati' : 'Suara aktif'}</Button>
    </div>
    <Freshness query={queue} />
    {queue.isPending && <Skeleton className="h-40 w-full" />}
    {queue.data && !stations.length && <Alert role="status"><AlertDescription>Anda belum ditugaskan ke stasiun dapur mana pun. Minta supervisor menugaskan stasiun di pengaturan outlet.</AlertDescription></Alert>}
    {stations.length > 1 && <div className="flex flex-wrap gap-2" role="group" aria-label="Pilih stasiun">
      <Button variant={station === null ? 'default' : 'outline'} aria-pressed={station === null} className="h-11" onClick={() => setStation(null)}>Semua stasiun</Button>
      {stations.map((s) => <Button key={s.id} variant={station === s.id ? 'default' : 'outline'} aria-pressed={station === s.id} className="h-11" onClick={() => setStation(s.id)}>{s.name}</Button>)}
    </div>}
    {queue.data && stations.length > 0 && <div className={twoStep ? 'grid gap-6 lg:grid-cols-2' : ''}>
      {columns.map((col) => <section key={col.id} className="space-y-3" aria-labelledby={`col-${col.id}`}>
        <h2 id={`col-${col.id}`} className="text-lg font-semibold">{col.title} <span className="text-muted-foreground">({col.cards.length})</span></h2>
        {!col.cards.length && <p className="text-sm text-muted-foreground">Belum ada pesanan.</p>}
        <ul className={twoStep ? 'space-y-3' : 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3'}>{col.cards.map((c) => <Card key={c.key} card={c} twoStep={twoStep} now={now} busy={busy.has(c.key)} run={(card, to, items) => void run(card, to, items)} />)}</ul>
      </section>)}
    </div>}
  </div>
}

/** Production queue for kitchen staff (their stations), supervisors, and company admins. */
export default function KitchenScreen() {
  return <OutletGate roles={['kitchen', 'supervisor']} denied="Hanya staf dapur, supervisor, dan admin perusahaan yang dapat membuka layar dapur.">
    {({ outletId }) => <KitchenBoard outletId={outletId} />}
  </OutletGate>
}
