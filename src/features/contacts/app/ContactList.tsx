/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Ban, CheckCircle2, ClipboardPaste, Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { CopyTsv } from '@/ui/CopyTsv'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { useMoney } from '@/features/ledger/app/ui'
import { CONTACT_KINDS, type Contact, type ContactKind, type ContactSummary } from '../contract'
import { ContactDrawer } from './ContactDrawer'
import { ContactImport } from './ContactImport'
import { ContactSheet, type ContactTarget } from './ContactSheet'
import { useContactActions } from './contact-actions'

const FACETS: Facet[] = [{ id: 'status', title: 'Status', options: [{ value: 'active', label: 'Aktif' }, { value: 'inactive', label: 'Nonaktif' }] }]
const FACET_IDS = FACETS.map((facet) => facet.id)

const COPY: Record<ContactKind, { title: string; description: string; endpoint: string; path: string; balance: string; other: string; otherPath: string; empty: string }> = {
  customer: { title: 'Pelanggan', description: 'Orang dan usaha yang membeli dari Anda, beserta piutangnya.', endpoint: '/api/customers', path: '/app/customers', balance: 'Piutang', other: 'pemasok', otherPath: '/app/vendors',
    empty: 'Belum ada pelanggan. Tambahkan satu, atau tempel daftar dari spreadsheet.' },
  vendor: { title: 'Pemasok', description: 'Orang dan usaha tempat Anda membeli, beserta utang kepada mereka.', endpoint: '/api/vendors', path: '/app/vendors', balance: 'Utang', other: 'pelanggan', otherPath: '/app/customers',
    empty: 'Belum ada pemasok. Tambahkan satu, atau tempel daftar dari spreadsheet.' },
}

/** /app/customers and /app/vendors: contacts of one kind with search and status filter; a row opens its drawer (`?view=`), `?new=1` opens the form. */
export function ContactList({ kind }: { kind: ContactKind }) {
  const copy = COPY[kind]
  const { format } = useMoney()
  const navigate = useNavigate()
  const table = useDataTable<ContactSummary>({ endpoint: copy.endpoint, facets: FACET_IDS, defaultSort: 'name' })
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const [target, setTarget] = useState<ContactTarget | null>(null)
  const [importing, setImporting] = useState(false)
  const actions = useContactActions((contact) => { if (viewId === contact.id) view.close() })
  const items = table.data?.items ?? []
  const at = items.findIndex((contact) => contact.id === viewId)

  // `?new=1` (the palette's "Pelanggan baru") opens an empty form once.
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    if (!params.has('new')) return
    setTarget({ kind })
    setParams((current) => { const copyParams = new URLSearchParams(current); copyParams.delete('new'); return copyParams }, { replace: true })
  }, [params, setParams, kind])

  const edit = async (id: number) => setTarget({ contact: await request<Contact>(`/api/contacts/${id}`) })

  const columns: Column<ContactSummary>[] = [
    { id: 'name', header: 'Nama', sortable: true, cell: (contact) => <div className="min-w-0">
      <button type="button" className="flex items-center gap-1.5 text-left font-medium hover:text-primary hover:underline" onClick={() => view.open(contact.id)}>
        {contact.display_name}{!contact.active && <Badge variant="outline">Nonaktif</Badge>}
      </button>
      {contact.company_name && <p className="truncate text-xs text-muted-foreground">{contact.company_name}</p>}
    </div> },
    { id: 'phone', header: 'Telepon', className: 'hidden md:table-cell', cell: (contact) => contact.phone || <span className="text-muted-foreground">—</span> },
    { id: 'email', header: 'Email', className: 'hidden lg:table-cell', cell: (contact) => contact.email || <span className="text-muted-foreground">—</span> },
    { id: 'balance', header: copy.balance, sortable: true, className: 'text-right', cell: (contact) => <span className="tabular-nums">{format(contact.balance)}</span> },
    ...(kind === 'customer' ? [{ id: 'overdue', header: 'Jatuh tempo', sortable: true, className: 'hidden text-right sm:table-cell', cell: (contact: ContactSummary) => contact.overdue > 0
      ? <span className="tabular-nums text-destructive" title="Sisa faktur yang sudah lewat jatuh tempo">{format(contact.overdue)}</span> : <span className="text-muted-foreground">—</span> }] : []),
  ]

  const tsv = () => [['Nama', 'Perusahaan', 'Telepon', 'Email', copy.balance, ...(kind === 'customer' ? ['Jatuh tempo'] : []), 'Status'],
    ...items.map((contact) => [contact.display_name, contact.company_name, contact.phone, contact.email, contact.balance, ...(kind === 'customer' ? [contact.overdue] : []), contact.active ? 'Aktif' : 'Nonaktif'])]

  return <div className="space-y-6">
    <PageHeader title={copy.title} description={copy.description}
      actions={<>
        <CopyTsv rows={tsv} />
        <Button variant="outline" size="sm" onClick={() => setImporting(true)}><ClipboardPaste />Impor</Button>
        <Button onClick={() => setTarget({ kind })}><Plus />{CONTACT_KINDS[kind].label} baru</Button>
      </>} />
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(contact) => contact.id} searchPlaceholder="Cari nama, perusahaan, telepon, email…" empty={copy.empty}
      actions={(contact) => <RowActions label={`Aksi untuk ${contact.display_name}`} actions={[
        { label: 'Lihat', icon: Eye, onSelect: () => view.open(contact.id) },
        { label: 'Ubah', icon: Pencil, onSelect: () => void edit(contact.id) },
        { label: contact.active ? 'Nonaktifkan' : 'Aktifkan', icon: contact.active ? Ban : CheckCircle2, onSelect: () => void actions.toggle(contact) },
      ]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => actions.remove(contact) }]} />} />
    <ContactDrawer id={viewId} onClose={view.close} onEdit={(contact) => setTarget({ contact })} onToggle={(contact) => void actions.toggle(contact)} onDelete={actions.remove}
      onOpenPair={(contact) => navigate(`${copy.otherPath}?view=${contact.pair_id}`)}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
    <ContactSheet target={target} onClose={() => setTarget(null)} />
    <ContactImport kind={kind} open={importing} onOpenChange={setImporting} />
    {actions.dialogs}
  </div>
}

export const Customers = () => <ContactList kind="customer" />
export const Vendors = () => <ContactList kind="vendor" />
