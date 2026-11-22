/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Ban, CheckCircle2, MessageCircle, Pencil, ScrollText, Trash2 } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { RowActions } from '@/ui/RowActions'
import { formatDate, sourceLink, useMoney } from '@/features/ledger/app/ui'
import { CONTACT_KINDS, type Contact, type ContactEntries } from '../contract'
import { PeekLink } from '@/features/ledger/app/peek'

/** `0812-345` → `62812345` for wa.me; null when there is no number. */
export function whatsappLink(number: string): string | null {
  const digits = number.replace(/\D/g, '')
  if (digits.length < 6) return null
  return `https://wa.me/${digits.startsWith('0') ? `62${digits.slice(1)}` : digits}`
}

/** One contact: profile, balance, and the entries that mention it. */
export function ContactDrawer({ id, onClose, onEdit, onToggle, onDelete, onOpenPair, onPrevious, onNext }: {
  id: number | null
  onClose: () => void
  onEdit: (contact: Contact) => void
  onToggle: (contact: Contact) => void
  onDelete: (contact: Contact) => void
  /** Opens the paired contact (it lives on the other page). */
  onOpenPair: (contact: Contact) => void
  onPrevious?: () => void
  onNext?: () => void
}) {
  const { format } = useMoney()
  const { data, isPending, error, refetch } = useQuery<Contact>({ queryKey: [`/api/contacts/${id}`], enabled: id !== null })
  const contact = data && data.id === id ? data : undefined
  const whatsapp = contact ? whatsappLink(contact.whatsapp || contact.phone) : null
  const owed = contact?.kind === 'customer' ? 'Piutang (pelanggan berutang)' : 'Utang (kita berutang)'

  return <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide
    loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
    title={contact?.display_name ?? ''} subtitle={contact ? [CONTACT_KINDS[contact.kind].label, contact.company_name].filter(Boolean).join(' · ') : undefined}
    status={contact && !contact.active && <Badge variant="outline">Nonaktif</Badge>}
    actions={contact && <>
      <Button size="sm" variant="outline" onClick={() => onEdit(contact)}><Pencil />Ubah</Button>
      <Button size="sm" variant="outline" asChild><Link to={`/app/reports/${contact.kind === 'customer' ? 'customer' : 'vendor'}-statement?contact=${contact.id}`}><ScrollText />Rekening</Link></Button>
      {whatsapp && <Button size="sm" variant="outline" asChild><a href={whatsapp} target="_blank" rel="noreferrer"><MessageCircle />WhatsApp</a></Button>}
      <RowActions label={`Aksi untuk ${contact.display_name}`} actions={[
        { label: contact.active ? 'Nonaktifkan' : 'Aktifkan', icon: contact.active ? Ban : CheckCircle2, onSelect: () => onToggle(contact) },
      ]} danger={[{ label: contact.used > 0 ? 'Hapus (sudah punya transaksi)' : 'Hapus', icon: Trash2, onSelect: () => onDelete(contact), disabled: contact.used > 0 }]} />
    </>}
    tabs={contact ? [
      { id: 'detail', label: 'Detail', content: <div className="space-y-6">
        <div className="rounded-lg border p-4">
          <p className="text-xs text-muted-foreground">{owed}</p>
          <p className="text-2xl font-semibold tabular-nums">{format(contact.balance)}</p>
          {contact.overdue > 0 && <p className="text-sm text-destructive"><span className="tabular-nums">{format(contact.overdue)}</span> sudah lewat jatuh tempo</p>}
          <p className="text-xs text-muted-foreground">
            {contact.last_activity ? `Transaksi terakhir ${formatDate(contact.last_activity)}` : 'Belum ada transaksi'}
            {contact.credit_limit !== null && ` · batas kredit ${format(contact.credit_limit)}`}
          </p>
        </div>
        <DetailList>
          <DetailItem label="Email">{contact.email ? <a className="underline-offset-2 hover:underline" href={`mailto:${contact.email}`}>{contact.email}</a> : '—'}</DetailItem>
          <DetailItem label="Telepon">{contact.phone || '—'}</DetailItem>
          <DetailItem label="WhatsApp">{contact.whatsapp || '—'}</DetailItem>
          <DetailItem label="Nama kontak">{contact.person_name || '—'}</DetailItem>
          <DetailItem label="NPWP"><span className="tabular-nums">{contact.npwp || '—'}</span></DetailItem>
          <DetailItem label="Termin">{contact.payment_terms_days > 0 ? `${contact.payment_terms_days} hari` : 'Tunai'}</DetailItem>
          <DetailItem label="Mata uang">{contact.currency_code ?? 'Mata uang dasar'}</DetailItem>
          {contact.pair_id !== null && <DetailItem label={contact.kind === 'customer' ? 'Juga pemasok' : 'Juga pelanggan'}>
            <button type="button" className="underline-offset-2 hover:underline" onClick={() => onOpenPair(contact)}>{contact.pair_name}</button>
          </DetailItem>}
          <DetailItem label="Alamat penagihan" wide><span className="whitespace-pre-line">{contact.billing_address || '—'}</span></DetailItem>
          <DetailItem label="Alamat pengiriman" wide><span className="whitespace-pre-line">{contact.shipping_address || '—'}</span></DetailItem>
          <DetailItem label="Catatan" wide><span className="whitespace-pre-line">{contact.notes || '—'}</span></DetailItem>
        </DetailList>
      </div> },
      { id: 'entries', label: 'Jurnal', content: <ContactEntriesTab contact={contact} /> },
    ] : undefined} />
}

function ContactEntriesTab({ contact }: { contact: Contact }) {
  const { format } = useMoney()
  const { data, isPending, error } = useQuery<ContactEntries>({ queryKey: [`/api/contacts/${contact.id}/entries`] })
  if (error) return <p className="text-sm text-destructive">{error.message}</p>
  if (isPending) return <p className="text-sm text-muted-foreground">Memuat…</p>
  if (data.items.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">Belum ada jurnal untuk kontak ini.</p>
  return <div className="space-y-2">
    <Table>
      <TableHeader><TableRow><TableHead>Tanggal</TableHead><TableHead>Sumber</TableHead><TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Kredit</TableHead></TableRow></TableHeader>
      <TableBody>
        {data.items.map((entry) => {
          const source = sourceLink(entry.source_type, entry.source_id)
          return <TableRow key={entry.id}>
            <TableCell className="whitespace-nowrap">{formatDate(entry.date)}</TableCell>
            <TableCell className="min-w-40">
              {source.href ? <PeekLink className="underline-offset-2 hover:underline" to={source.href}>{source.label}</PeekLink> : source.label}
              <p className="text-xs text-muted-foreground">{entry.account_code} {entry.account_name}{entry.memo ? ` · ${entry.memo}` : ''}</p>
            </TableCell>
            <TableCell className="text-right tabular-nums">{entry.debit ? format(entry.debit) : ''}</TableCell>
            <TableCell className="text-right tabular-nums">{entry.credit ? format(entry.credit) : ''}</TableCell>
          </TableRow>
        })}
      </TableBody>
    </Table>
    {data.total > data.items.length && <p className="text-xs text-muted-foreground">Menampilkan {data.items.length} dari {data.total} entri terbaru.</p>}
  </div>
}
