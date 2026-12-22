/** @jsxImportSource react */
// A partner's PO List (`/akun/po/:code`): add quantities while the list is open (only upwards; staff take off), see the
// estimate, and say how many more they need once a product is full. Closed: the list and its history.
import { useEffect, useRef, useState } from 'react'
import { ImageIcon, Loader2, Minus, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { dateLabel, formatNumber, poTime, rupiah } from '../format'
import { BUYER_PAYMENT_LABELS, PAYMENT_STATUS_LABELS } from '../order'
import type { StoreProduct } from '../picker'
import { entryKey, type PoEstimate, type PoFillLine, type PoListView } from '../po'
import { buyerPrice, combinations, comboLabel } from '../pricing'

type Answer<T> = { ok: true; data: T } | { ok: false; error?: string; errors?: Record<string, string> }
async function post<T>(url: string, body: unknown): Promise<Answer<T>> {
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await response.json().catch(() => ({})) as T & { error?: string; errors?: Record<string, string> }
    return response.ok ? { ok: true, data } : { ok: false, error: data.error, errors: data.errors }
  } catch { return { ok: false, error: 'Gagal terhubung. Periksa koneksi.' } }
}

const sold = (p: StoreProduct) => combinations(p.groups).filter((combo) => buyerPrice(p.priceRules, p.resellerRules, combo))

export function PoFill({ list: initial }: { list: PoListView }) {
  const [list, setList] = useState(initial)
  const [draft, setDraft] = useState<Record<string, number>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [estimate, setEstimate] = useState<PoEstimate | null>(initial.estimate)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const api = `/api/shopkit/po/${list.code}`
  const saved = new Map(list.entries.map((e) => [entryKey(e.code, e.combo), e]))
  const lines: PoFillLine[] = list.products.flatMap(({ product: p }) => sold(p).map((combo) => {
    const key = entryKey(p.code, combo), from = saved.get(key)?.qty ?? 0
    return { code: p.code, combo, from, qty: draft[key] ?? from }
  }))
  const changed = lines.filter((l) => l.qty > l.from)
  const more = changed.reduce((sum, l) => sum + l.qty - l.from, 0)
  const filled = JSON.stringify(lines.filter((l) => l.qty > 0))
  const first = useRef(true)

  // The server prices the edited list: group prices, wholesale tiers, and automatic discounts.
  useEffect(() => {
    if (first.current) { first.current = false; return }
    if (!list.canFill) return
    if (filled === '[]') { setEstimate(null); return }
    let current = true
    const timer = setTimeout(async () => {
      const answer = await post<PoEstimate>(`${api}/estimate`, { lines: JSON.parse(filled) as PoFillLine[] })
      if (current && answer.ok) setEstimate(answer.data)
    }, 400)
    return () => { current = false; clearTimeout(timer) }
  }, [filled, api, list.canFill])

  async function save() {
    setBusy(true); setErrors({})
    const answer = await post<PoListView>(`${api}/fill`, { lines: changed })
    setBusy(false); setAsking(false)
    if (answer.ok) { setList(answer.data); setDraft({}); setEstimate(answer.data.estimate); toast.success('Komitmen tersimpan.'); return }
    if (answer.errors) setErrors(answer.errors)
    toast.error(answer.error ?? 'Periksa jumlah yang ditandai.')
  }

  if (!list.canFill) return <Locked list={list} />
  return <div className="space-y-5">
    <aside className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <p className="font-semibold">Jumlah yang kamu isi adalah komitmen beli.</p>
      <p>Toko memproduksi berdasarkan angka ini. Setelah disimpan, jumlah bisa ditambah tetapi tidak bisa kamu kurangi sendiri, dan wajib dibayar pada masa bayar{list.payFrom && list.payUntil && ` (rencana ${dateLabel(list.payFrom)} – ${dateLabel(list.payUntil)})`}.</p>
    </aside>
    <h2 className="font-semibold">List Komitmen</h2>
    <ul className="space-y-3">{list.products.map(({ product, left, max }) => {
      const own = lines.filter((l) => l.code === product.code)
      const mine = own.reduce((sum, l) => sum + l.qty, 0), before = own.reduce((sum, l) => sum + l.from, 0)
      // How many more fit, after what is typed on every variation.
      const room = Math.min(left === null ? Infinity : left - (mine - before), max === null ? Infinity : max - mine)
      return <li key={product.code} className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex gap-3">
          <span className="size-14 shrink-0 overflow-hidden rounded-md bg-muted">{product.images[0] ? <img src={`/media/${product.images[0]}`} alt="" className="size-full object-cover" />
            : <span className="grid size-full place-items-center text-muted-foreground/50"><ImageIcon className="size-5" /></span>}</span>
          <div className="min-w-0"><h3 className="font-medium">{product.name}</h3>
            <p className="text-sm text-muted-foreground">{[left !== null && `Sisa kuota ${formatNumber(Math.max(0, left - (mine - before)))}`, max !== null && `maks. ${formatNumber(max)} per reseller`].filter(Boolean).join(' · ') || 'Tanpa batas kuota'}</p></div>
        </div>
        <div className="space-y-2">{own.map((line) => {
          const key = entryKey(line.code, line.combo)
          const label = comboLabel(product.groups, line.combo)
          const price = buyerPrice(product.priceRules, product.resellerRules, line.combo, Math.max(1, line.qty))!.price
          const set = (qty: number) => { setDraft((d) => ({ ...d, [key]: Math.min(Math.max(line.from, qty), line.qty + Math.max(0, room)) })); setErrors(({ [key]: _k, [line.code]: _c, ...rest }) => rest) }
          return <div key={key}><div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-sm">{label && <span className="block font-medium">{label}</span>}<span className="tabular-nums text-muted-foreground">{rupiah(price)}</span></p>
            <div className="flex shrink-0 items-center rounded-lg border">
              <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={`Kurangi ${product.name} ${label}`} disabled={busy || line.qty <= line.from} onClick={() => set(line.qty - 1)}><Minus /></Button>
              <Input inputMode="numeric" className="h-11 w-16 border-0 px-0 text-center tabular-nums shadow-none" aria-label={`Jumlah ${product.name} ${label}`} disabled={busy} value={line.qty}
                onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, '').slice(0, 7)); setDraft((d) => ({ ...d, [key]: n })) }} onBlur={() => set(typed(line, room))} />
              <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={`Tambah ${product.name} ${label}`} disabled={busy || room <= 0} onClick={() => set(line.qty + 1)}><Plus /></Button>
            </div>
          </div>
          {errors[key] && <p className="text-sm text-destructive" role="alert">{errors[key]}</p>}</div>
        })}</div>
        {errors[product.code] && <p className="text-sm text-destructive" role="alert">{errors[product.code]}</p>}
        {own.length > 0 && (left === 0 || (max !== null && before >= max)) && <Want api={api} full={left === 0 ? 'Kuotanya sudah habis.' : 'Jumlahmu sudah maksimal.'}
          options={own.map(({ code, combo }) => ({ code, combo, label: comboLabel(product.groups, combo), wanted: saved.get(entryKey(code, combo))?.wanted ?? 0 }))} />}
      </li>
    })}</ul>

    {list.events.length > 0 && <History list={list} />}

    <div className="sticky bottom-0 z-20 -mx-4 space-y-3 border-t bg-background/95 p-4 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
      {estimate && <div className="flex items-end justify-between gap-3">
        <p className="text-sm text-muted-foreground">Perkiraan{estimate.discount > 0 && `, sudah diskon ${rupiah(estimate.discount)}`}<span className="block text-xs">Harga akhir dihitung saat checkout, belum termasuk ongkir.</span></p>
        <p className="shrink-0 text-lg font-semibold tabular-nums">{rupiah(estimate.total)}</p>
      </div>}
      {asking ? <div className="space-y-3" role="alertdialog" aria-label="Tambah ke komitmen">
        <p className="text-sm">Tambah <strong>{formatNumber(more)} barang</strong> ke List Komitmenmu? Setelah tersimpan, jumlahnya tidak bisa kamu kurangi sendiri dan wajib dibayar pada masa bayar.</p>
        <div className="flex gap-2"><Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => setAsking(false)}>Kembali</Button>
          <Button type="button" className="h-11 flex-1" disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}Ya, saya berkomitmen</Button></div>
      </div> : <>
        <Button type="button" size="lg" className="h-12 w-full" disabled={!more} onClick={() => setAsking(true)}>Tambah ke komitmen</Button>
        <p className="text-sm text-muted-foreground" aria-live="polite">{more ? `Menambah ${formatNumber(more)}, belum disimpan.` : `Komitmenmu: ${formatNumber(list.total)} barang.${list.total ? ' Untuk mengurangi, hubungi toko.' : ''}`}</p>
      </>}
    </div>
  </div>
}

/** What was typed, held between what is saved and what still fits (`room` already counts the typed quantity). */
const typed = (line: PoFillLine, room: number) => Math.max(line.from, line.qty + Math.min(0, room))

/** One form per product; with variations, the partner picks which one they need more of. */
function Want({ api, full, options }: { api: string; full: string; options: { code: string; combo: number[]; label: string; wanted: number }[] }) {
  const [sent, setSent] = useState(() => options.map((o) => o.wanted))
  const [at, setAt] = useState(() => Math.max(0, options.findIndex((o) => o.wanted > 0)))
  const [value, setValue] = useState(sent[at] ? String(sent[at]) : '')
  const [busy, setBusy] = useState(false)
  const option = options[at]!, id = `want-${option.code}`
  async function submit() {
    setBusy(true)
    const wanted = Number(value || 0)
    const answer = await post(`${api}/want`, { code: option.code, combo: option.combo, wanted })
    setBusy(false)
    if (!answer.ok) { toast.error(answer.error ?? 'Gagal mengirim.'); return }
    setSent((all) => all.map((n, i) => i === at ? wanted : n))
    toast.success('Terkirim ke toko.')
  }
  const asked = options.flatMap((o, i) => sent[i] ? [`${o.label ? `${o.label}: ` : ''}${formatNumber(sent[i])}`] : [])
  return <form className="space-y-2 rounded-lg bg-muted/60 p-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
    <label htmlFor={id} className="block text-sm font-medium">{full} Masih butuh berapa lagi?</label>
    {options.length > 1 && <select aria-label="Variasi" className="h-10 w-full rounded-md border border-input bg-background px-3 text-base sm:text-sm" value={at} disabled={busy}
      onChange={(e) => { const i = Number(e.target.value); setAt(i); setValue(sent[i] ? String(sent[i]) : '') }}>{options.map((o, i) => <option key={o.label} value={i}>{o.label}</option>)}</select>}
    <div className="flex gap-2"><Input id={id} inputMode="numeric" className="h-10 bg-background" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      <Button type="submit" variant="outline" className="h-10" disabled={busy || (value === '' && !sent[at])}>Kirim</Button></div>
    {asked.length > 0 && <p className="text-sm">Sudah dikirim: {asked.join('; ')}</p>}
    <p className="text-xs text-muted-foreground">Hanya masukan untuk toko. Tidak menambah List Komitmenmu.</p>
  </form>
}

function Locked({ list }: { list: PoListView }) {
  const all = list.entries.filter((e) => e.qty > 0), entries = all.filter((e) => e.cancelled === null)
  const total = entries.reduce((sum, e) => sum + e.qty, 0)
  const paying = list.phase === 'payment' || list.phase === 'finished'
  const paid = entries.reduce((sum, e) => sum + e.paid, 0), left = entries.reduce((sum, e) => sum + Math.max(0, e.qty - e.ordered), 0)
  const waiting = entries.filter((e) => e.ordered > e.paid).reduce((sum, e) => sum + e.ordered - e.paid - e.refunded, 0), refunded = entries.reduce((sum, e) => sum + e.refunded, 0)
  return <div className="space-y-5">
    {paying && total > 0 && <section className="space-y-3 rounded-xl border bg-card p-5">
      <p className="font-semibold">{formatNumber(paid)} dari {formatNumber(total)} barang sudah lunas</p>
      <div className="flex h-2 overflow-hidden rounded-full bg-muted"><div className="bg-primary" style={{ width: `${(paid / total) * 100}%` }} /><div className="bg-amber-400" style={{ width: `${(Math.max(0, waiting) / total) * 100}%` }} /></div>
      <p className="text-sm text-muted-foreground">{[waiting > 0 && `${formatNumber(waiting)} menunggu pembayaran`, left > 0 && `${formatNumber(left)} belum checkout`, refunded > 0 && `${formatNumber(refunded)} direfund`].filter(Boolean).join(', ') || 'Semua komitmenmu sudah dibayar. Terima kasih!'}</p>
      {left > 0 && (list.canPay ? <Button asChild size="lg" className="h-12 w-full"><a href={`/akun/po/${list.code}/bayar`}>Bayar {formatNumber(left)} barang</a></Button>
        : list.phase === 'payment' && <p className="text-sm font-medium text-destructive">Masa bayar sudah lewat. Hubungi toko untuk menyelesaikan komitmenmu.</p>)}
    </section>}
    <section className="rounded-xl border bg-card p-5">
      <h2 className="font-semibold">{list.phase === 'scheduled' ? 'Produk di PO ini' : 'List Komitmen'}</h2>
      {list.phase === 'scheduled' ? <ul className="mt-2 divide-y text-sm">{list.products.map((p) => <li key={p.product.code} className="py-2.5">{p.product.name}</li>)}</ul>
        : all.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">List Komitmenmu kosong.</p> : <>
          <ul className="mt-2 divide-y text-sm">{all.map((e) => <li key={entryKey(e.code, e.combo)} className="flex justify-between gap-3 py-2.5">
            <span>{e.name}{e.variant && <span className="text-muted-foreground"> · {e.variant}</span>}{e.cancelled !== null && <span className="block text-destructive">Dibatalkan toko: {e.cancelled}</span>}</span><span className="shrink-0 whitespace-nowrap text-right font-medium tabular-nums">{formatNumber(e.qty)}{paying && e.cancelled === null && <span className="block text-xs font-normal text-muted-foreground">{e.paid >= e.qty ? 'lunas' : `${formatNumber(e.paid)} lunas`}</span>}</span></li>)}</ul>
          <p className="flex justify-between border-t pt-3 font-semibold"><span>Total</span><span className="tabular-nums">{formatNumber(total)}</span></p>
          {list.estimate && list.phase !== 'cancelled' && !paying && <p className="mt-1 flex justify-between text-sm text-muted-foreground"><span>Perkiraan, belum termasuk ongkir</span><span className="tabular-nums">{rupiah(list.estimate.total)}</span></p>}
        </>}
    </section>
    {list.orders.length > 0 && <section className="rounded-xl border bg-card p-5"><h2 className="font-semibold">Pesanan dari PO ini</h2>
      <ul className="mt-2 divide-y text-sm">{list.orders.map((o) => <li key={o.number}><a href={o.url} className="flex items-center justify-between gap-3 py-3 hover:text-primary">
        <span><span className="block font-medium">{o.number}</span><span className="text-muted-foreground">{formatNumber(o.qty)} barang · {poTime(o.at, list.timeZone)}</span></span>
        <span className="shrink-0">{BUYER_PAYMENT_LABELS[o.status] ?? PAYMENT_STATUS_LABELS[o.status]} ›</span></a></li>)}</ul></section>}
    {list.events.length > 0 && <History list={list} />}
  </div>
}

const History = ({ list }: { list: PoListView }) => <section className="rounded-xl border bg-card p-5">
  <h2 className="font-semibold">Riwayat</h2>
  <ul className="mt-2 space-y-2 text-sm text-muted-foreground">{list.events.map((e, i) => <li key={i}>
    {poTime(e.at, list.timeZone)} · {e.kind === 'qty' ? `${e.actor === null ? 'Kamu mengisi' : 'Toko mengubah'} ${e.label}: ${formatNumber(e.from)} → ${formatNumber(e.to)}` : e.label}{e.reason && ` (${e.reason})`}</li>)}</ul>
</section>
