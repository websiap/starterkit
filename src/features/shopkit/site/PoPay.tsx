/** @jsxImportSource react */
// Paying from a PO List (`/akun/po/:code/bayar`): how much of the commitment goes into this order (another address is
// another order), then the normal checkout.
import { useState } from 'react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { CART_MAX_LINES } from '../cart-pricing'
import { formatNumber } from '../format'
import { entryKey, type PoListView } from '../po'
import { CheckoutPage } from './CheckoutPage'

export function PoPay({ list, turnstileKey }: { list: PoListView; turnstileKey: string }) {
  const open = list.entries.map((e) => ({ ...e, key: entryKey(e.code, e.combo), left: e.qty - e.ordered })).filter((e) => e.left > 0 && e.cancelled === null)
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(open.map((e) => [e.key, e.left])))
  const [paying, setPaying] = useState(false)
  const lines = open.filter((e) => qty[e.key]! > 0).map((e) => ({ code: e.code, combo: e.combo, qty: qty[e.key]! }))
  const total = lines.reduce((sum, l) => sum + l.qty, 0)
  if (paying) return <CheckoutPage turnstileKey={turnstileKey} po={{ code: list.code, lines, onEdit: () => setPaying(false) }} />
  const fill = (all: boolean) => setQty(Object.fromEntries(open.map((e) => [e.key, all ? e.left : 0])))
  return <form className="mx-auto max-w-2xl space-y-4" onSubmit={(e) => { e.preventDefault(); if (total && lines.length <= CART_MAX_LINES) setPaying(true) }}>
    <p className="text-sm text-muted-foreground">Pilih jumlah untuk pesanan ini. Mau kirim ke beberapa alamat? Isi jumlah untuk alamat pertama dulu, lalu ulangi untuk sisanya.</p>
    <div className="flex gap-2"><Button type="button" variant="outline" size="sm" onClick={() => fill(true)}>Isi semua sisa</Button><Button type="button" variant="outline" size="sm" onClick={() => fill(false)}>Kosongkan</Button></div>
    <ul className="divide-y rounded-xl border bg-card">{open.map((e) => <li key={e.key} className="flex items-center justify-between gap-3 p-4">
      <label htmlFor={e.key} className="min-w-0"><span className="block font-medium">{e.name}</span>
        <span className="block text-sm text-muted-foreground">{[e.variant, `sisa ${formatNumber(e.left)} dari ${formatNumber(e.qty)}`].filter(Boolean).join(' · ')}</span></label>
      <Input id={e.key} inputMode="numeric" className="h-11 w-20 shrink-0 text-center tabular-nums" value={qty[e.key]}
        onChange={(event) => setQty((all) => ({ ...all, [e.key]: Math.min(e.left, Number(event.target.value.replace(/\D/g, '').slice(0, 7))) }))} />
    </li>)}</ul>
    {lines.length > CART_MAX_LINES && <p className="text-sm text-destructive" role="alert">Maksimal {CART_MAX_LINES} jenis barang per pesanan. Kosongkan sebagian, lalu bayar di pesanan berikutnya.</p>}
    <Button type="submit" size="lg" className="h-12 w-full" disabled={!total || lines.length > CART_MAX_LINES}>{total ? `Lanjut checkout ${formatNumber(total)} barang` : 'Isi jumlah dulu'}</Button>
  </form>
}
