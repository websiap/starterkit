/** @jsxImportSource react */
import { useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { DIRECTION_LABEL, type Category, type Direction } from '../contract'
import { Field, Line, Lines, Load, Section } from './bits'
import { useMe } from './me'

const URL_CATEGORIES = '/api/bukuwarga/cash/categories'

export default function Categories() {
  const { can } = useMe()
  const [asking, setAsking] = useState<Category | Direction | null>(null)
  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/kas', label: 'Kas' }} title="Kategori kas" description="Laporan bulanan dijumlah per kategori." />
    <Load<{ items: Category[] }> url={URL_CATEGORIES}>{({ items }) => <div className="grid items-start gap-6 lg:grid-cols-2">{(['in', 'out'] as const).map(direction => {
      const rows = items.filter(row => row.direction === direction)
      return <Section key={direction} title={DIRECTION_LABEL[direction]} actions={can('cash') && <Button size="sm" variant="outline" onClick={() => setAsking(direction)}><Plus />Tambah</Button>}>
        <Lines count={rows.length} empty="Belum ada kategori.">{rows.map(row => <Line key={row.id} title={row.name} note={row.fixed ? 'Diisi oleh aplikasi' : undefined}>
          {row.archived && <Badge variant="secondary">Diarsipkan</Badge>}
          {can('cash') && !row.fixed && <Button size="icon" variant="ghost" aria-label={`Ubah ${row.name}`} onClick={() => setAsking(row)}><Pencil /></Button>}
        </Line>)}</Lines>
      </Section>
    })}</div>}</Load>
    {asking && <CategoryDialog of={asking} onClose={() => setAsking(null)} />}
  </div>
}

function CategoryDialog({ of, onClose }: { of: Category | Direction; onClose: () => void }) {
  const old = typeof of === 'string' ? null : of
  const [archived, setArchived] = useState(old?.archived ?? false)
  return <FormDialog title={old ? `Ubah ${old.name}` : `Tambah kategori ${DIRECTION_LABEL[of as Direction].toLowerCase()}`} description="Nama baru juga tampil di laporan bulan sebelumnya." submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async data => { await request(old ? `${URL_CATEGORIES}/${old.id}` : URL_CATEGORIES, old ? 'PUT' : 'POST', { name: data.get('name'), ...(old ? { archived } : { direction: of }) }); onClose() }}>
    <Field label="Nama" htmlFor="name"><Input id="name" name="name" required maxLength={60} defaultValue={old?.name} autoComplete="off" /></Field>
    {old && <label className="flex items-center gap-2 text-sm"><Checkbox checked={archived} onCheckedChange={value => setArchived(value === true)} />Sembunyikan dari pilihan (arsip)</label>}
  </FormDialog>
}
