/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, Circle, Copy, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import type { SetupStatus } from '@/features/mailbox/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { cn } from '@/ui/utils'

const full = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short' })
export const SETUP_KEY = ['/api/admin/mailbox-setup']
const DOCS = 'https://developers.cloudflare.com/email-service/configuration/email-routing-addresses/'

/** The setup status, refreshed every few seconds while a guide is open, so the "first message arrived" step turns green by itself. */
export const useSetupStatus = () => useQuery<SetupStatus>({ queryKey: SETUP_KEY, refetchInterval: 5000 })

function Copyable({ value }: { value: string }) {
  return <span className="inline-flex items-center gap-1 rounded-md border bg-muted/50 py-0.5 pr-0.5 pl-2 align-middle font-mono text-sm">
    {value}
    <Button type="button" variant="ghost" size="icon-xs" aria-label={`Salin ${value}`}
      onClick={() => navigator.clipboard.writeText(value).then(() => toast.success('Disalin.'), () => toast.error('Tidak bisa menyalin.'))}><Copy /></Button>
  </span>
}

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: ReactNode }) {
  return <li className="flex gap-4">
    <span className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border text-sm font-medium', done && 'border-success bg-success/15 text-success')} aria-label={done ? 'Selesai' : `Langkah ${n}`}>
      {done ? <Check className="size-4" /> : n}
    </span>
    <div className="min-w-0 flex-1 space-y-2 pb-6 text-sm">
      <h3 className="font-medium">{title}</h3>
      <div className="space-y-2 text-muted-foreground [&_strong]:text-foreground">{children}</div>
    </div>
  </li>
}

/** `/admin/email`: how to connect the domain's mail to this app through Cloudflare Email Routing, with live progress. */
export default function EmailGuide() {
  const { data: status, error } = useSetupStatus()
  const domain = status?.domain || 'domain-anda.com'
  const test = `coba@${domain}`
  const host = location.hostname
  const worker = host.endsWith('.workers.dev') ? host.split('.')[0] : null
  const received = (status?.emails ?? 0) > 0

  return <div className="max-w-3xl space-y-6">
    <PageHeader title="Panduan Email Routing" back={{ to: '/admin/settings', label: 'Pengaturan' }}
      description="Cara menyambungkan email sebuah domain ke aplikasi ini lewat Cloudflare Email Routing. Langkah-langkah di bawah menandai dirinya selesai saat datanya terlihat di sini." />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}

    <Card>
      <CardHeader><CardTitle>Status</CardTitle><CardDescription>Aplikasi tidak bisa melihat sisi Cloudflare. Satu-satunya bukti Email Routing sampai ke sini adalah email yang benar-benar diterima.</CardDescription></CardHeader>
      <CardContent>
        {!status ? <Skeleton className="h-16 w-full" /> : <ul className="space-y-2 text-sm">
          {[
            [!!status.domain, status.domain ? <>Domain email: <Copyable value={status.domain} /></> : 'Domain email belum diisi, jadi semua email ditolak.'],
            [status.catchAll, status.catchAll ? 'Catch-all aplikasi menyala: alamat baru dibuat saat email pertamanya datang.' : 'Catch-all aplikasi mati: hanya alias yang dibuat manual menerima email.'],
            [received, received ? <>{status.emails} email sudah diterima. Terakhir {full.format(new Date(status.lastReceivedAt! * 1000))}.</> : 'Belum ada email yang diterima.'],
          ].map(([ok, text], index) => <li key={index} className="flex items-center gap-2">
            {ok ? <Check className="size-4 shrink-0 text-success" /> : <Circle className="size-4 shrink-0 text-muted-foreground" />}<span>{text as ReactNode}</span>
          </li>)}
        </ul>}
        {received && <Alert className="mt-4" role="status"><AlertDescription>Email Routing sudah tersambung. Anda tidak perlu mengulang langkah di bawah kecuali mengganti domain.</AlertDescription></Alert>}
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle>Langkah</CardTitle><CardDescription>Nama menu di dashboard Cloudflare bisa sedikit berbeda dari yang tertulis. Dokumentasi resminya: <a className="underline" href={DOCS} target="_blank" rel="noreferrer">Email Routing<ExternalLink className="ml-0.5 inline size-3.5" /></a>.</CardDescription></CardHeader>
      <CardContent>
        <ol>
          <Step n={1} title="Siapkan domain di Cloudflare" done={!!status?.domain}>
            <p>Domain harus ada di akun Cloudflare yang sama dengan aplikasi ini, dengan nameserver Cloudflare. Pakai satu domain untuk satu aplikasi: email domain lain ditolak.</p>
            <p>Pakai domain percobaan dulu jika domain yang sama masih menerima email aktif lewat penyedia lain. Mengaktifkan Email Routing mengganti record MX domain itu.</p>
          </Step>
          <Step n={2} title="Isi Domain email di Pengaturan" done={!!status?.domain}>
            <p>Buka <Link className="underline" to="/admin/settings">Pengaturan</Link>, bagian <strong>Email</strong>, isi <strong>Domain email</strong> dengan domain tadi (huruf kecil, tanpa <code>@</code>), lalu Simpan. Selama kosong, semua email ditolak.</p>
          </Step>
          <Step n={3} title="Aktifkan Email Routing pada domain" done={received}>
            <p>Di <a className="underline" href="https://dash.cloudflare.com/" target="_blank" rel="noreferrer">dashboard Cloudflare<ExternalLink className="ml-0.5 inline size-3.5" /></a>, pilih domain, lalu buka <strong>Email → Email Routing</strong> (di dashboard yang lebih baru: <strong>Compute → Email Service → Email Routing</strong>) dan mulai pengaturannya.</p>
            <p>Cloudflare menawarkan menambah record <strong>MX</strong> dan <strong>SPF (TXT)</strong> untuk domain. Setujui, lalu tunggu statusnya aktif.</p>
          </Step>
          <Step n={4} title="Arahkan catch-all ke Worker aplikasi ini" done={received}>
            <p>Di Email Routing, buka tab <strong>Routing rules</strong>. Pada <strong>Catch-all address</strong>: nyalakan sampai statusnya <strong>Active</strong>, pilih aksi <strong>Send to a Worker</strong>, pilih Worker aplikasi ini{worker ? <> (<Copyable value={worker} />, dari alamat yang sedang Anda buka)</> : <> (nama yang Anda pakai saat deploy, bawaannya <code>mailbox</code>)</>}, lalu <strong>Save</strong>.</p>
            <p>Dengan catch-all, semua alamat di domain masuk ke aplikasi, termasuk yang salah ketik; aplikasi yang memutuskan menerima atau menolaknya.</p>
            <Alert><AlertDescription>
              <p>Catch-all hanya tersedia untuk domain utama. Jika domain email di atas adalah subdomain, setiap alamat butuh aturan sendiri (<strong>Custom address → Send to a Worker</strong>), dan hanya alamat yang punya aturan yang sampai ke aplikasi.</p>
            </AlertDescription></Alert>
            <p>Alamat yang sudah punya aturan sendiri di Email Routing (misalnya diteruskan ke Gmail) tetap berjalan menurut aturannya, tidak lewat aplikasi. Jika dua aturan memakai pola yang sama, hanya yang tampil paling atas yang bekerja.</p>
          </Step>
          <Step n={5} title="Kirim email percobaan" done={received}>
            <p>Dari alamat email lain (misalnya Gmail), kirim email ke <Copyable value={test} />. Alamat itu belum ada: catch-all aplikasi membuatnya saat email pertama datang. Email yang masuk bisa dibaca semua orang yang punya akun.</p>
            <p>{received ? 'Email sudah diterima. Lihat di ' : 'Setelah email tiba, langkah ini menandai dirinya selesai dan emailnya muncul di '}<Link className="underline" to="/app/mail" reloadDocument>Email</Link>. Halaman ini memeriksa tiap beberapa detik; email biasanya tiba dalam hitungan detik, kadang sampai beberapa menit.</p>
          </Step>
        </ol>
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle>Jika tidak berhasil</CardTitle></CardHeader>
      <CardContent>
        <dl className="space-y-4 text-sm">
          {[
            ['Pengirim menerima pesan gagal "Address not found"', 'Domain email di Pengaturan belum diisi atau berbeda dengan domain tujuan, alias itu dimatikan, atau catch-all aplikasi mati dan alamatnya belum dibuat manual di Alamat.'],
            ['Pengirim menerima pesan gagal "Too many new addresses today"', 'Batas alamat otomatis per hari tercapai. Naikkan "Batas alias otomatis per 24 jam" di Pengaturan, atau buat alamatnya manual. Penolakan ini permanen: pengirim tidak mencoba lagi sendiri.'],
            ['Tidak ada email dan tidak ada pesan gagal', 'Catch-all belum Active atau menunjuk ke tujuan lain, record MX belum aktif (cek tab DNS atau status Email Routing), atau Worker yang dipilih bukan aplikasi ini. Email dari Gmail ke alamat Gmail sendiri sering tidak dikirim ke luar: kirim dari akun lain.'],
            ['Email tiba tanpa isi atau gagal untuk email HTML besar', 'Paket Workers Free membatasi CPU 10 ms per email, dan email HTML besar bisa melebihinya. Workers Paid dianjurkan. Email yang gagal diurai tetap muncul dan file .eml aslinya bisa diunduh.'],
            ['Perlu melihat apa yang terjadi', 'Jalankan: bunx wrangler tail <nama-worker>, di terminal saat mengirim email percobaan.'],
          ].map(([problem, cause]) => <div key={problem}><dt className="font-medium">{problem}</dt><dd className="text-muted-foreground">{cause}</dd></div>)}
        </dl>
      </CardContent>
    </Card>
  </div>
}

/** The strip above the settings form: where the setup stands, and the way to the guide. */
export function EmailBanner() {
  const { data: status } = useSetupStatus()
  if (!status) return null
  const received = status.emails > 0
  return <Alert className="max-w-3xl" role="status">
    <AlertDescription className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="min-w-0 flex-1">
        {!status.domain ? 'Domain email belum diisi, jadi semua email ditolak. Isi pada bagian Email di bawah, lalu sambungkan Email Routing.'
          : !received ? <>Domain <strong>{status.domain}</strong> sudah diisi, tetapi belum ada email yang diterima. Sambungkan Email Routing di Cloudflare.</>
            : <>Email Routing berjalan: {status.emails} email diterima, terakhir {full.format(new Date(status.lastReceivedAt! * 1000))}.</>}
      </span>
      <Badge variant={received ? 'success' : 'secondary'}>{received ? 'Tersambung' : 'Belum tersambung'}</Badge>
      <Button variant={received ? 'outline' : 'default'} size="sm" asChild><Link to="/admin/email">Panduan Email Routing</Link></Button>
    </AlertDescription>
  </Alert>
}
