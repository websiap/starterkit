/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Banknote, Bell, Circle, CircleCheck, Copy, Eye, MailWarning, MousePointerClick, PackageCheck, Share2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { formatNumber } from '@/ui/number'
import { PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { MAIL_REASONS, mailCount } from '../mail-reason'
import { rp } from '../product'
import type { Home, StatPeriod } from '../stat'
import { PeriodTabs } from './PeriodTabs'

const SETUP = [
  { key: 'mail', label: 'Atur pengiriman email', to: '/admin/settings' },
  { key: 'payment', label: 'Aktifkan metode pembayaran', to: '/admin/settings/payment' },
  { key: 'product', label: 'Buat produk pertama', to: '/admin/halaman' },
] as const

const time = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
const SETTINGS = <Link className="underline" to="/admin/settings">Pengaturan</Link>

/** What is wrong with the shop's email (SPEC 27): it fails now, some buyers never got theirs, or nobody gets the notices. */
function MailAlerts({ mail, unsent, notices, setup }: Home) {
  return <>
    {mail && <Alert variant="destructive" role="alert"><MailWarning /><AlertTitle>Email toko gagal terkirim</AlertTitle><AlertDescription>
      <p>Sejak {time.format(mail.since)}, {mailCount(mail.count)} email belum terkirim. {MAIL_REASONS[mail.reason]}</p>
      <p>Pesanan tetap masuk, tetapi pembeli mungkin tidak menerima email pesanan dan kode untuk membuka Area Pembeli.</p>
      <p>Buka {SETTINGS}, periksa bagian Email (SMTP), simpan, lalu kirim email tes. Peringatan ini hilang sendiri setelah email berhasil terkirim.</p>
    </AlertDescription></Alert>}
    {!mail && unsent.count > 0 && <Alert><MailWarning /><AlertTitle>{mailCount(unsent.count)} pesanan lunas belum mendapat email</AlertTitle><AlertDescription>
      <p>Email untuk pesanan ini gagal terkirim dan tidak dicoba lagi. Buka pesanannya, lalu tekan "Kirim ulang email":</p>
      <p className="flex flex-wrap gap-x-3 gap-y-1">{unsent.orders.map((n) => <Link key={n} className="underline" to={`/admin/pesanan?order=${n}`}>{n}</Link>)}{unsent.count > unsent.orders.length && <span>dan lainnya</span>}</p>
    </AlertDescription></Alert>}
    {setup.mail && !notices && <Alert><Bell /><AlertTitle>Anda tidak menerima email tentang pesanan</AlertTitle><AlertDescription>
      <p>Belum ada alamat untuk pemberitahuan pesanan baru dan laporan transfer. Buka {SETTINGS}, lalu isi "Email pemberitahuan toko" di bagian Toko.</p>
    </AlertDescription></Alert>}
  </>
}

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast.success('Link disalin.') } catch { toast.error('Link gagal disalin. Salin langsung dari halaman ini.') }
}

// Beranda (SPEC 13): the store link, transfers waiting, the numbers, and the setup checklist until it is complete.
export default function Beranda() {
  const [period, setPeriod] = useState<StatPeriod>(7)
  const { data, error } = useQuery<Home>({ queryKey: [`/api/admin/kios/beranda?hari=${period}`], placeholderData: keepPreviousData })
  const origin = window.location.origin
  const totals = data?.totals
  const card = { loading: !data }
  return <div className="space-y-6">
    <PageHeader title="Beranda" description="Ringkasan toko." actions={<PeriodTabs value={period} options={[7, 30]} onChange={setPeriod} />} />
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm text-muted-foreground">Link toko Anda</p>
        <a className="block truncate font-medium text-primary underline underline-offset-4" href="/" target="_blank" rel="noopener">{origin}</a>
      </div>
      <div className="flex gap-3"><Button variant="outline" onClick={() => void copy(origin)}><Copy />Salin</Button>
      {'share' in navigator && <Button onClick={() => { navigator.share({ url: origin }).catch(() => undefined) }}><Share2 />Bagikan</Button>}</div>
    </div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {data && <MailAlerts {...data} />}
    {!!data?.waiting && <Link to="/admin/pesanan?tab=reported" className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm hover:bg-warning/20">
      <Bell className="size-4 shrink-0 text-warning" />{formatNumber(data.waiting)} transfer menunggu konfirmasi Anda.
    </Link>}
    {(data || !error) && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard {...card} label="Dilihat" icon={Eye} value={totals && formatNumber(totals.views)} />
      <StatCard {...card} label="Klik" icon={MousePointerClick} value={totals && formatNumber(totals.clicks)} />
      <StatCard {...card} label="Pesanan lunas" icon={PackageCheck} value={totals && formatNumber(totals.orders)} />
      <StatCard {...card} label="Pendapatan" icon={Banknote} value={totals && rp(totals.revenue)} />
    </div>}
    {data && SETUP.some((s) => !data.setup[s.key]) && <section className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Mulai berjualan</h2>
      <ul className="space-y-2">{SETUP.map(({ key, label, to }) => <li key={key}>
        <Link to={to} className="flex items-center gap-2 text-sm hover:underline">
          {data.setup[key] ? <CircleCheck className="size-4 shrink-0 text-success" /> : <Circle className="size-4 shrink-0 text-muted-foreground" />}
          {label}<span className="sr-only">{data.setup[key] ? ' (selesai)' : ' (belum)'}</span>
        </Link>
      </li>)}</ul>
    </section>}
  </div>
}
