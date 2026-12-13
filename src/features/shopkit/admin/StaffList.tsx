/** @jsxImportSource react */
// Hak Akses (`/admin/staff`): every staff account and what it may do. Accounts themselves are made on the Staf page.
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { EmptyState, PageHeader } from '@/ui/page'
import { PERMISSION_GROUPS, type StaffMember } from '../permissions'
import { SectionNav, SETTINGS_LINKS } from './SectionNav'

/** "Order, Produk": the parts of the store a limited account works in. */
const areas = (m: StaffMember) => PERMISSION_GROUPS.filter((g) => g.items.some((i) => m.permissions.includes(i.key))).map((g) => g.label).join(', ') || 'Belum ada izin'

export default function StaffList() {
  const { data, error } = useQuery<StaffMember[]>({ queryKey: ['/api/admin/shopkit/staff'] })
  return <div className="space-y-6">
    <PageHeader title="Hak Akses" description="Tentukan apa yang boleh dilakukan tiap staf. Staf baru punya akses penuh sampai Anda membatasinya di sini."
      actions={<Button variant="outline" asChild><Link to="/admin/users">Kelola akun staf</Link></Button>} />
    <SectionNav links={SETTINGS_LINKS} label="Pengaturan" />
    {error ? <EmptyState title="Gagal memuat staf" description={error.message} />
      : !data ? <div className="grid place-items-center py-16 text-muted-foreground"><Loader2 className="animate-spin" /></div>
      : <ul className="divide-y rounded-xl border bg-card">{data.map((m) => <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{m.name}{m.self && <span className="font-normal text-muted-foreground"> (Anda)</span>}</p>
          <p className="truncate text-sm text-muted-foreground">{m.full ? 'Semua menu, termasuk pengaturan dan staf' : `${areas(m)} · ${m.permissions.length} izin`}</p>
        </div>
        {!m.active && <Badge variant="outline">Nonaktif</Badge>}
        <Badge variant={m.full ? 'default' : 'secondary'}>{m.full ? 'Akses penuh' : 'Terbatas'}</Badge>
        {!m.self && <Button size="sm" variant="outline" asChild><Link to={`/admin/staff/${m.id}`}>Atur Akses</Link></Button>}
      </li>)}</ul>}
  </div>
}
