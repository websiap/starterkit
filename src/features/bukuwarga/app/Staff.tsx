/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { NativeSelect } from '@/ui/components/native-select'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { ROLE_LABEL, STAFF_ROLES, type StaffRole, type StaffRow } from '../contract'
import { Line, Lines, Load, Section } from './bits'

const RIGHTS: Record<StaffRole, string> = {
  ketua: 'Melihat semuanya kecuali kode rumah. Mengurus rumah, pengumuman, kegiatan, ronda, dan memutuskan surat.',
  bendahara: 'Mengurus iuran, pembayaran, bukti transfer, kas, tutup bulan, dan kode rumah. Tidak melihat surat.',
  sekretaris: 'Mengurus rumah, pengumuman, kegiatan, surat, dan ronda. Tidak melihat bukti transfer dan kode rumah.',
  pengawas: 'Hanya melihat iuran, kas, laporan, dan riwayat.',
}

export default function Staff() {
  const [busy, setBusy] = useState(0)
  async function change(row: StaffRow, role: string) {
    setBusy(row.userId)
    try { await request(`/api/bukuwarga/staff/${row.userId}`, 'PUT', { role: role || null }); toast.success(`Peran ${row.name} disimpan.`) }
    catch (error) { toast.error((error as Error).message) }
    finally { setBusy(0) }
  }
  return <div className="space-y-6">
    <PageHeader title="Pengurus" description="Beri peran pada akun pengurus. Akun dibuat di halaman Pengguna."
      actions={<Button asChild variant="outline"><Link to="/admin/users"><UserPlus />Buat akun</Link></Button>} />
    <Section title="Akun">
      <Load<{ items: StaffRow[] }> url="/api/bukuwarga/staff">{({ items }) => <Lines count={items.length} empty="Belum ada akun selain admin. Buat akun pengurus lebih dulu.">
        {items.map(row => <Line key={row.userId} title={row.name} note={<>{row.username}{!row.active && <Badge variant="secondary" className="ml-2">Nonaktif</Badge>}</>}>
          <NativeSelect aria-label={`Peran ${row.name}`} wrapperClassName="w-36" value={row.role ?? ''} disabled={busy === row.userId} onChange={event => void change(row, event.target.value)}>
            <option value="">Tanpa peran</option>
            {STAFF_ROLES.map(role => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}
          </NativeSelect>
        </Line>)}
      </Lines>}</Load>
    </Section>
    <Section title="Hak setiap peran">
      <dl className="grid gap-3 text-sm sm:grid-cols-[8rem_1fr]">{STAFF_ROLES.map(role => <div key={role} className="contents"><dt className="font-medium">{ROLE_LABEL[role]}</dt><dd className="text-muted-foreground">{RIGHTS[role]}</dd></div>)}</dl>
    </Section>
  </div>
}
