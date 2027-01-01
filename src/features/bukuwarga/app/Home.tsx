/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, Check, CircleAlert, Home as HomeIcon, UserCog, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { request } from '@/ui/shared'
import { SETUP_STEPS, dayDate, monthName, type Community, type HomeData, type SetupState, type SetupStep } from '../contract'
import { Field, Line, Lines, Load, Money, Section } from './bits'
import { OpeningForm } from './Cash'
import { AddType } from './DuesTypes'
import { eventNote } from './Events'
import { useMe } from './me'

export default function Home() {
  const { me, role } = useMe()
  if (!me) return null
  if (!role) return <EmptyState icon={UserCog} title="Akun Anda belum diberi peran." description="Minta admin memilih peran untuk akun ini di halaman Pengurus." />
  return <div className="space-y-6">
    <PageHeader title={me.community.name} description={`Selamat datang, ${me.name}. Hari ini ${dayDate(me.today)}.`} />
    <Load<HomeData> url="/api/bukuwarga/home">{data => <View data={data} today={me.today} community={me.community} />}</Load>
  </div>
}

const Tile = ({ to, children }: { to: string; children: React.ReactNode }) => <Link to={to} className="block rounded-lg outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/50">{children}</Link>

function View({ data, today, community }: { data: HomeData; today: string; community: Community }) {
  const { cash, dues, proofs, letters, events, ronda, setup } = data, month = monthName(today)
  const tasks = [proofs ? { to: '/app/bukti', label: `${proofs} bukti transfer menunggu diperiksa` } : null, letters ? { to: '/app/surat', label: `${letters} surat menunggu keputusan` } : null].filter(row => row !== null)
  return <>
    {setup && <Setup state={setup} today={today} community={community} />}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Tile to="/app/kas"><StatCard label="Saldo kas" icon={Wallet} value={<Money value={cash.balance} />} /></Tile>
      <Tile to="/app/kas"><StatCard label={`Masuk ${month}`} icon={ArrowDownLeft} value={<Money value={cash.monthIn} />} /></Tile>
      <Tile to="/app/kas"><StatCard label={`Keluar ${month}`} icon={ArrowUpRight} value={<Money value={cash.monthOut} />} /></Tile>
      <Tile to="/app/tagihan"><StatCard label="Tunggakan" icon={CircleAlert} value={<Money value={dues.arrears} />} hint={dues.late ? `${dues.late} rumah menunggak` : 'Tidak ada yang menunggak'} /></Tile>
    </div>
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Section title={`Iuran ${month}`} actions={<Button asChild size="sm" variant="outline"><Link to="/app/iuran">Papan iuran</Link></Button>}>
        {dues.charged ? <div className="space-y-2"><p className="text-sm"><b>{dues.paid}</b> dari <b>{dues.charged}</b> rumah sudah lunas.</p>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${dues.paid} dari ${dues.charged} rumah sudah lunas`}><div className="h-full bg-primary" style={{ width: `${dues.paid / dues.charged * 100}%` }} /></div></div>
          : <p className="text-sm text-muted-foreground">Belum ada rumah yang ditagih bulan ini.</p>}
      </Section>
      {(proofs !== null || letters !== null) && <Section title="Perlu diputuskan"><Lines count={tasks.length} empty="Tidak ada yang menunggu.">{tasks.map(task => <Line key={task.to} title={task.label}><Button asChild size="sm"><Link to={task.to}>Buka</Link></Button></Line>)}</Lines></Section>}
      {events && <Section title="Kegiatan terdekat" actions={<Button asChild size="sm" variant="outline"><Link to="/app/kegiatan">Semua</Link></Button>}><Lines count={events.length} empty="Belum ada kegiatan.">{events.map(row => <Line key={row.id} title={row.title} note={eventNote(row, row.next!)} />)}</Lines></Section>}
      {ronda && <Section title="Ronda malam ini" actions={<Button asChild size="sm" variant="outline"><Link to="/app/ronda">Jadwal</Link></Button>}><Lines count={ronda.length} empty="Tidak ada kelompok yang bertugas malam ini.">{ronda.map(group => <Line key={group.id} title={group.name} note={group.members.map(member => `${member.personName} (${member.houseNumber})`).join(', ') || 'Belum ada anggota'} />)}</Lines></Section>}
    </div>
  </>
}

const STEPS: Record<SetupStep, { title: string; note: string }> = {
  community: { title: 'Nama komunitas', note: 'Tampil di kuitansi, laporan, dan link warga.' },
  opening: { title: 'Saldo awal kas', note: 'Uang kas yang ada sekarang, beserta tanggalnya.' },
  dues: { title: 'Iuran pertama', note: 'Misalnya iuran bulanan, dengan tarif rumah kosong.' },
  houses: { title: 'Daftar rumah', note: 'Tempel dari spreadsheet atau unggah .xlsx, boleh dengan tunggakan awal.' },
}

/** First-run steps, in the order they help most. Each can be skipped and done later on its own page. */
function Setup({ state, today, community }: { state: SetupState; today: string; community: Community }) {
  const [open, setOpen] = useState<SetupStep | null>(null)
  const close = () => setOpen(null), next = SETUP_STEPS.find(step => state[step] === 'open')
  const skip = (step: SetupStep) => void request('/api/bukuwarga/home', 'POST', { step }).catch((error: Error) => toast.error(error.message))
  return <Section title="Mulai memakai BukuWarga" description="Empat langkah sebelum mencatat pembayaran pertama. Setiap langkah boleh dilewati dan diisi nanti." className="border-primary/40">
    <ol className="-my-2.5 divide-y">{SETUP_STEPS.map((step, i) => <li key={step} className="flex flex-wrap items-center gap-3 py-3">
      <span className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${state[step] === 'done' ? 'border-primary bg-primary text-primary-foreground' : ''}`}>{state[step] === 'done' ? <Check className="size-4" aria-label="Selesai" /> : i + 1}</span>
      <div className="min-w-0 flex-1 basis-48"><div className="text-sm font-medium">{STEPS[step].title}{state[step] === 'skipped' && <Badge variant="secondary" className="ml-2">Dilewati</Badge>}</div><div className="text-xs text-muted-foreground">{STEPS[step].note}</div></div>
      {state[step] !== 'done' && <div className="flex gap-2">
        {state[step] === 'open' && <Button size="sm" variant="ghost" onClick={() => skip(step)}>Lewati</Button>}
        {step === 'houses' ? <Button asChild size="sm" variant={step === next ? 'default' : 'outline'}><Link to="/app/rumah"><HomeIcon />Isi rumah</Link></Button>
          : <Button size="sm" variant={step === next ? 'default' : 'outline'} onClick={() => setOpen(step)}>Isi</Button>}
      </div>}
    </li>)}</ol>
    {open === 'community' && <CommunityForm community={community} onClose={close} />}
    {open === 'opening' && <OpeningForm onClose={close} />}
    {open === 'dues' && <AddType today={today} onClose={close} />}
  </Section>
}

function CommunityForm({ community, onClose }: { community: Community; onClose: () => void }) {
  return <FormDialog title="Nama komunitas" description="Bisa diubah lagi di Pengaturan, bersama rekening tujuan dan kepala surat." submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async data => { await request('/api/admin/settings/bukuwarga', 'PUT', { changes: { 'bukuwarga.name': data.get('name'), 'bukuwarga.type': data.get('type'), 'bukuwarga.address': data.get('address'), 'bukuwarga.timezone': data.get('timezone') } }); toast.success('Nama komunitas disimpan.'); onClose() }}>
    <Field label="Nama" htmlFor="name"><Input id="name" name="name" required maxLength={80} autoComplete="off" placeholder="RT 07 Cempaka" /></Field>
    <div className="grid grid-cols-2 gap-4">
      <Field label="Jenis" htmlFor="type"><NativeSelect id="type" name="type" defaultValue={community.type}><option value="RT">RT</option><option value="RW">RW</option></NativeSelect></Field>
      <Field label="Zona waktu" htmlFor="timezone"><NativeSelect id="timezone" name="timezone"><option value="Asia/Jakarta">WIB</option><option value="Asia/Makassar">WITA</option><option value="Asia/Jayapura">WIT</option></NativeSelect></Field>
    </div>
    <Field label="Alamat" htmlFor="address"><Textarea id="address" name="address" rows={3} maxLength={300} defaultValue={community.address} /></Field>
  </FormDialog>
}
