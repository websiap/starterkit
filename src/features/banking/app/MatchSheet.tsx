/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertCircle, HandCoins, Search, Tags } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { formatDate, sourceLink, useMoney } from '@/features/ledger/app/ui'
import { MATCH_DAYS, type MatchCandidate, type MatchCandidates, type StatementLineRow } from '../contract'

const keyOf = (candidate: Pick<MatchCandidate, 'source_type' | 'source_id'>) => `${candidate.source_type}:${candidate.source_id}`

/** Where "Buat pembayaran" goes: the payment form filled from the line, coming back to this tab to match what was saved. */
export function paymentFromLine(line: StatementLineRow, contactId: number | null): string {
  const back = `/app/banking/${line.account_id}?tab=statement&match=${line.id}`
  const params = new URLSearchParams({ date: line.date, account: String(line.account_id), amount: String(Math.abs(line.amount)), return: back, ...(contactId ? { contact: String(contactId) } : {}) })
  return `${line.amount > 0 ? '/app/payments/new' : '/app/payments-made/new'}?${params}`
}

/**
 * "Cocokkan": links a new statement line to what the books already hold with the same amount on this account (a
 * payment, receipt, expense, transfer...), suggestions first; or, when nothing is recorded yet, creates the payment
 * from the line or categorizes it.
 */
export function MatchSheet({ line, onClose, onCategorize }: { line: StatementLineRow | null; onClose: () => void; onCategorize: (line: StatementLineRow) => void }) {
  const { format } = useMoney()
  const [query, setQuery] = useState('')
  const [typed, setTyped] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setQuery(''); setTyped(''); setChosen(null); setError(null) }, [line?.id])
  useEffect(() => { const timer = setTimeout(() => setQuery(typed.trim()), 250); return () => clearTimeout(timer) }, [typed])
  const { data, isPending, error: loadError } = useQuery<MatchCandidates>({
    queryKey: [`/api/bank-statements/lines/${line?.id}/candidates?${new URLSearchParams({ q: query })}`], enabled: line !== null,
  })
  const candidates = data?.candidates ?? []
  const picked = candidates.find((candidate) => keyOf(candidate) === chosen) ?? null
  // The best suggestion starts chosen; anything else is chosen by hand.
  const first = candidates[0]
  useEffect(() => { if (chosen === null && first?.suggested) setChosen(keyOf(first)) }, [chosen, first])
  const signed = (value: number) => (value < 0 ? `−${format(-value)}` : `+${format(value)}`)

  async function save() {
    if (!line) return
    if (!picked) return setError('Pilih transaksi yang dicocokkan.')
    setBusy(true); setError(null)
    try {
      await request(`/api/bank-statements/lines/${line.id}/match`, 'POST', { sourceType: picked.source_type, sourceId: picked.source_id })
      toast.success(`Mutasi dicocokkan dengan ${picked.number ?? sourceLink(picked.source_type, picked.source_id).label}.`)
      onClose()
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Gagal mencocokkan.') } finally { setBusy(false) }
  }

  const incoming = (line?.amount ?? 0) > 0
  return <FormSheet open={line !== null} onOpenChange={(open) => { if (!open) onClose() }} dirty={false} busy={busy} onSubmit={() => void save()} submitLabel="Cocokkan"
    title="Cocokkan mutasi" description={line ? `${formatDate(line.date)} · ${line.description}` : undefined}>
    {line && <>
      <div className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
        <span className="text-muted-foreground">{incoming ? 'Uang masuk' : 'Uang keluar'}{line.reference ? ` · ${line.reference}` : ''}</span>
        <span className="font-medium tabular-nums">{signed(line.amount)}</span>
      </div>
      {error && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Cari nomor atau keterangan" className="pl-8" aria-label="Cari transaksi" />
        </div>
        <p className="text-xs text-muted-foreground">Transaksi di rekening ini dengan jumlah yang sama ({signed(line.amount)}) dan belum dicocokkan dengan mutasi lain.</p>
        {isPending ? <Skeleton className="h-24 w-full" />
          : loadError ? <Alert variant="destructive"><AlertCircle /><AlertDescription>{loadError.message}</AlertDescription></Alert>
          : candidates.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">{query ? 'Tidak ada yang cocok dengan pencarian ini.' : 'Belum ada transaksi dengan jumlah ini di pembukuan.'}</p>
          : <div role="radiogroup" aria-label="Transaksi" className="divide-y rounded-lg border">
            {candidates.map((candidate) => {
              const source = sourceLink(candidate.source_type, candidate.source_id)
              const on = keyOf(candidate) === chosen
              return <button key={keyOf(candidate)} type="button" role="radio" aria-checked={on} onClick={() => { setChosen(keyOf(candidate)); setError(null) }}
                className={cn('flex w-full items-start justify-between gap-3 p-3 text-left text-sm hover:bg-muted/50', on && 'bg-primary/5 ring-2 ring-primary ring-inset')}>
                <span className="min-w-0">
                  <span className="block font-medium">{candidate.number ?? source.label}</span>
                  <span className="block text-xs text-muted-foreground">{source.label} · {formatDate(candidate.date)}{candidate.days > 0 ? ` (${candidate.days} hari ${candidate.date < line.date ? 'sebelum' : 'sesudah'})` : ''}</span>
                  {candidate.memo && <span className="block truncate text-xs text-muted-foreground">{candidate.memo}</span>}
                  <span className="mt-1 flex flex-wrap gap-1">
                    {candidate.suggested && <Badge variant="secondary">Disarankan</Badge>}
                    {candidate.mentioned && <Badge variant="outline">Nomornya ada di keterangan</Badge>}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">{signed(candidate.amount)}</span>
              </button>
            })}
          </div>}
        {candidates.some((candidate) => !candidate.suggested) && <p className="text-xs text-muted-foreground">Disarankan: tanggalnya paling jauh {MATCH_DAYS} hari dari mutasi.</p>}
      </div>
      <div className="space-y-2 rounded-lg border border-dashed p-3 text-sm">
        <p className="text-muted-foreground">Belum dicatat di pembukuan?</p>
        {data?.contact && <p className="text-xs text-muted-foreground">{incoming ? 'Pelanggan' : 'Pemasok'} dari keterangan: <span className="font-medium text-foreground">{data.contact.name}</span></p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" asChild><Link to={paymentFromLine(line, data?.contact?.id ?? null)}><HandCoins />{incoming ? 'Buat pembayaran diterima' : 'Buat pembayaran tagihan'}</Link></Button>
          <Button type="button" size="sm" variant="outline" onClick={() => onCategorize(line)}><Tags />Kategorikan</Button>
        </div>
      </div>
    </>}
  </FormSheet>
}
