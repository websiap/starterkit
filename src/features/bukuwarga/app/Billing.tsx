/** @jsxImportSource react */
import { useState } from 'react'
import { Plus, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { billedText, billingMessage, rupiah, type Billing, type BillingRow } from '../contract'
import { Line, Lines, Load, Money, Section, linkUrl, openWa } from './bits'
import { useMe } from './me'
import { HouseLink, PaymentForm } from './pay'

export default function BillingPage() {
  return <Load<Billing> url="/api/bukuwarga/billing">{data => <View data={data} />}</Load>
}

function View({ data }: { data: Billing }) {
  const { can, today } = useMe()
  const [q, setQ] = useState('')
  const [rt, setRt] = useState('')
  const [shown, setShown] = useState(50)
  const [paying, setPaying] = useState<BillingRow | null>(null)
  const rts = [...new Set(data.items.map(row => row.rt).filter(Boolean))].sort(), words = q.trim().toLowerCase()
  const rows = data.items.filter(row => (!rt || row.rt === rt) && (!words || `${row.number} ${row.headName}`.toLowerCase().includes(words)))
  function bill(row: BillingRow) {
    openWa(row.phone!, billingMessage(data.template, { nama: row.headName, rumah: row.number, bulan: row.months, total: rupiah(row.total), link: linkUrl(data.link), komunitas: data.community }))
    void request(`/api/bukuwarga/houses/${row.id}/billed`, 'POST', {}).catch((error: Error) => toast.error(error.message))
  }
  return <div className="space-y-6">
    <PageHeader title="Tagihan" description={data.items.length ? <>{data.items.length} rumah menunggak, seluruhnya <Money value={data.total} className="font-semibold text-foreground" />. Pesan dibuka di WhatsApp, lalu Anda yang mengirim.</> : 'Tidak ada tunggakan.'} />
    {data.items.length > 0 && <div className="flex flex-wrap gap-2">
      <Input type="search" aria-label="Cari rumah" placeholder="Cari nomor atau nama…" className="max-w-64" value={q} onChange={e => setQ(e.target.value)} />
      {rts.length > 1 && <NativeSelect aria-label="RT" wrapperClassName="w-36" value={rt} onChange={e => setRt(e.target.value)}><option value="">Semua RT</option>{rts.map(name => <option key={name} value={name}>RT {name}</option>)}</NativeSelect>}
    </div>}
    <Section title="Rumah yang menunggak">
      <Lines count={rows.length} empty={data.items.length ? 'Tidak ada rumah yang cocok.' : 'Semua rumah sudah membayar.'}>{rows.slice(0, shown).map(row => <Line key={row.id}
        title={<><HouseLink id={row.id} number={row.number} /> · {row.headName}</>}
        note={<>{row.months}<br />{row.phone === '' ? 'Nomor WA belum diisi' : billedText(row.billedAt, today) ?? 'Belum pernah ditagih'}</>}>
        <div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center">
          <Money value={row.total} className="font-semibold" />
          {can('dues') && <div className="flex gap-1">
            <Button size="icon" variant="outline" aria-label={`Catat pembayaran rumah ${row.number}`} onClick={() => setPaying(row)}><Plus /></Button>
            <Button size="sm" disabled={!row.phone} onClick={() => bill(row)}><Send />Tagih<span className="max-sm:sr-only"> via WA</span></Button>
          </div>}
        </div>
      </Line>)}</Lines>
      {rows.length > shown && <Button variant="outline" className="mt-4 w-full" onClick={() => setShown(shown + 100)}>Tampilkan lagi ({rows.length - shown})</Button>}
    </Section>
    {paying && <PaymentForm house={paying} onClose={() => setPaying(null)} />}
  </div>
}
