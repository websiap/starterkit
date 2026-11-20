/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link, useOutletContext } from 'react-router-dom'
import { BookOpen, CircleDashed, FilePlus2, Landmark, ReceiptText, Users } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import type { Workspace } from '@/ui/shared'
import { useSiteTitle } from '@/ui/site'
import { BankingCards } from '@/features/banking/app/BankingCards'
import { StockCards } from '@/features/inventory/app/StockCards'
import { PayablesCards } from '@/features/purchases/app/PayablesCards'
import { ActivityLists, ProfitAndChart } from '@/features/reports/app/DashboardCards'
import { ReceivablesCards } from '@/features/sales/app/ReceivablesCards'
import { MONTHS, TIMEZONES, type BooksState } from '../contract'
import { SetupWizard } from './SetupWizard'

const longDate = (date: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))

/** The first steps after setup, each a link to where it is done. A step without a page yet says so. */
const NEXT_STEPS = [
  { icon: BookOpen, title: 'Catat saldo awal', description: 'Saldo kas, bank, piutang, dan hutang per tanggal mulai pembukuan.', to: '/app/opening-balances' },
  { icon: Users, title: 'Tambah pelanggan dan pemasok', description: 'Tempel daftar kontak dari spreadsheet sekaligus.', to: '/app/customers' },
  { icon: ReceiptText, title: 'Buat faktur pertama', description: 'Kirim tautan faktur lewat WhatsApp, terima pembayaran.', to: '/app/invoices/new' },
  { icon: FilePlus2, title: 'Catat tagihan pemasok', description: 'Catat pembelian secara kredit, lalu bayar dari kas atau bank.', to: '/app/bills/new' },
  { icon: Landmark, title: 'Kelola kas dan bank', description: 'Lihat saldo, catat uang masuk, uang keluar, dan transfer.', to: '/app/banking' },
]

/** /app: the setup wizard until the books exist (admins), then the dashboard (the first steps show only while the books are empty). */
export default function Home() {
  const { user } = useOutletContext<Workspace>()
  const title = useSiteTitle()
  const { data, isPending, error, refetch } = useQuery<BooksState>({ queryKey: ['/api/ledger/books'] })

  if (isPending) return <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-4 w-96 max-w-full" /><Skeleton className="h-40 w-full" /></div>
  if (error) return <EmptyState title="Gagal memuat pembukuan." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
  if (!data.books) {
    if (user.role === 'admin') return <SetupWizard state={data} />
    return <EmptyState icon={CircleDashed} title="Pembukuan belum disiapkan" description="Admin perlu menyelesaikan penyiapan terlebih dahulu. Hubungi admin usaha Anda." />
  }

  const { books } = data
  return <div className="space-y-6">
    <PageHeader title={title} description={`Halo, ${user.username}. Hari ini ${longDate(data.today)}.`} />
    {data.inUse && <ProfitAndChart />}
    <ReceivablesCards />
    <PayablesCards />
    <BankingCards />
    <StockCards />
    {data.inUse && <ActivityLists />}
    <div className="grid gap-4 lg:grid-cols-3">
      {!data.inUse && <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Langkah berikutnya</CardTitle>
          <CardDescription>Mulai dari yang sudah tersedia; fitur lain hadir bertahap.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {NEXT_STEPS.map((item) => {
            const body = <>
              <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted"><item.icon className="size-4 text-muted-foreground" /></div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium">{item.title}</span>{item.to === null && <Badge variant="secondary">Segera</Badge>}</div>
                <p className="text-xs text-muted-foreground">{item.description}</p>
              </div>
            </>
            return item.to === null
              ? <div key={item.title} className="flex gap-3 rounded-lg border p-3 opacity-80">{body}</div>
              : <Link key={item.title} to={item.to} className="flex gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50">{body}</Link>
          })}
        </CardContent>
      </Card>}
      <Card className={data.inUse ? 'lg:col-span-3' : undefined}>
        <CardHeader><CardTitle>Pembukuan</CardTitle></CardHeader>
        <CardContent>
          <dl className="space-y-2 text-sm">
            {[
              ['Mata uang dasar', books.base_currency],
              ['Mulai pembukuan', longDate(books.books_start_date)],
              ['Awal tahun buku', MONTHS[books.fiscal_start_month - 1]],
              ['Zona waktu', TIMEZONES.find((zone) => zone.id === books.timezone)?.label ?? books.timezone],
              ['Tanggal kunci', books.lock_date ? longDate(books.lock_date) : 'Belum dikunci'],
            ].map(([label, value]) => <div key={label} className="flex justify-between gap-4"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium">{value}</dd></div>)}
          </dl>
        </CardContent>
      </Card>
    </div>
  </div>
}
