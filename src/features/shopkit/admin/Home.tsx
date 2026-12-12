/** @jsxImportSource react */
// Home: for now the setup checklist of a new store. Sales figures and orders needing action come with Phases 5 and 10.
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Circle } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { PageHeader } from '@/ui/page'
import { useSiteTitle } from '@/ui/site'
import type { GeneralSettings } from '../contract'
import type { CourierSummary, ShippingSettings } from '../shipping'
import type { PaymentSettings } from '../payment'
import type { ListPage } from '@/features/list/contract'

type Step = { label: string; done: boolean; to?: string; note?: string }

export default function Home() {
  const title = useSiteTitle()
  const { data } = useQuery<GeneralSettings>({ queryKey: ['/api/admin/shopkit/general'] })
  const { data: couriers } = useQuery<CourierSummary[]>({ queryKey: ['/api/admin/shopkit/couriers'] })
  const { data: shipping } = useQuery<ShippingSettings>({ queryKey: ['/api/admin/shopkit/shipping'] })
  const { data: payment } = useQuery<PaymentSettings>({ queryKey: ['/api/admin/shopkit/payment'] })
  const { data: products } = useQuery<ListPage<unknown>>({ queryKey: ['/api/admin/shopkit/products'] })
  const steps: Step[] = [
    { label: 'Isi nama dan alamat toko', done: !!data?.storeAddress.trim() && !!data.storeDistrict, to: '/admin/settings/general' },
    { label: 'Tambahkan produk pertama', done: (products?.total ?? 0) > 0, to: '/admin/product/new' },
    { label: 'Atur ongkos kirim', done: !!couriers?.some((c) => !c.hidden) || !!shipping?.pickup, to: '/admin/settings/shipping' },
    { label: 'Atur pembayaran', done: (!!payment?.bankTransfer && payment.accounts.length > 0) || !!payment?.cod, to: '/admin/settings/payment' },
  ]
  return <div className="space-y-6">
    <PageHeader title="Home" description={`Ringkasan ${title}.`} />
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Siapkan toko</CardTitle>
        <CardDescription>Langkah-langkah sebelum toko bisa menerima order.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="space-y-3">
          {steps.map((step) => <li key={step.label} className="flex items-center gap-3 text-sm">
            {step.done ? <CheckCircle2 className="size-5 text-emerald-600" aria-label="Selesai" /> : <Circle className="size-5 text-muted-foreground" aria-label="Belum" />}
            {step.to && !step.done ? <Link className="font-medium underline-offset-4 hover:underline" to={step.to}>{step.label}</Link>
              : <span className={step.done ? 'text-muted-foreground line-through' : ''}>{step.label}</span>}
            {step.note && <span className="ml-auto rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">{step.note}</span>}
          </li>)}
        </ol>
      </CardContent>
    </Card>
  </div>
}
