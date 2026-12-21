/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Ban, Copy, ExternalLink, FileText, Mail, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { REPORT_LIMITS, REPORT_STATUS_LABEL, reportPath, type ReportInput, type ReportStatus, type ReportSummary } from '@/features/reports/contract'
import type { Client } from '@/features/sites/contract'
import { ago, formatDateTime, selectClass } from '@/features/sites/app/format'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request, type Workspace } from '@/ui/shared'
import { LOCALE } from '@/locale'

// SPEC section 11: client reports. A report is made for a client and a calendar month, from the data of that month, and
// never changes afterwards. Its secret link expires after 90 days and can be revoked; it prints to PDF from the browser.

const STATUS_VARIANT: Record<ReportStatus, 'success' | 'secondary' | 'destructive'> = { active: 'success', expired: 'secondary', revoked: 'destructive' }
const linkOf = (report: ReportSummary) => `${location.origin}${reportPath(report.token)}`

export default function ReportsPage() {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const { data, error } = useQuery<ReportSummary[]>({ queryKey: ['/api/reports'], enabled: admin })
  const [creating, setCreating] = useState(false)
  const [revoking, setRevoking] = useState<ReportSummary | null>(null)
  const [removing, setRemoving] = useState<ReportSummary | null>(null)

  async function copy(report: ReportSummary) {
    try { await navigator.clipboard.writeText(linkOf(report)); toast.success('Link laporan disalin.') } catch { toast.error('Tidak bisa menyalin. Buka laporannya dan salin alamatnya.') }
  }
  async function email(report: ReportSummary) {
    try {
      await request(`/api/reports/${report.id}/email`, 'POST')
      toast.success(`Laporan dikirim ke email ${report.client_name}.`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
    }
  }
  const menu = (report: ReportSummary) => {
    const active = report.status === 'active'
    return <RowActions label={`Aksi untuk laporan ${report.client_name} ${report.period_label}`}
      actions={[
        { label: 'Buka', icon: ExternalLink, hidden: !active, onSelect: () => window.open(reportPath(report.token), '_blank', 'noopener') },
        { label: 'Salin link', icon: Copy, hidden: !active, onSelect: () => copy(report) },
        { label: 'Kirim email', icon: Mail, hidden: !active, onSelect: () => email(report) },
      ]}
      danger={[
        { label: 'Cabut link', icon: Ban, hidden: !active, onSelect: () => setRevoking(report) },
        { label: 'Hapus laporan', icon: Trash2, onSelect: () => setRemoving(report) },
      ]} />
  }
  const status = (report: ReportSummary) => <>
    <Badge variant={STATUS_VARIANT[report.status]}>{REPORT_STATUS_LABEL[report.status]}</Badge>
    <span className="block text-xs text-muted-foreground">
      {report.status === 'active' ? `sampai ${formatDateTime(report.expires_at)}` : report.revoked_at ? formatDateTime(report.revoked_at) : formatDateTime(report.expires_at)}
    </span>
  </>
  const sent = (report: ReportSummary) => report.emailed_at ? ago(report.emailed_at) : <span className="text-muted-foreground">Belum</span>

  const add = <Button onClick={() => setCreating(true)}><Plus />Buat laporan</Button>
  return <div className="space-y-6">
    <PageHeader title="Laporan" actions={admin && !!data?.length && add}
      description="Laporan bulanan untuk klien: pembaruan, uptime, gangguan, kerentanan yang ditutup, dan performa. Angkanya tetap setelah dibuat." />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {admin && !data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat laporan…</p>}
    {!admin && <EmptyState icon={FileText} title="Belum ada laporan" description="Hanya admin yang membuat laporan klien." />}
    {data?.length === 0 && <EmptyState icon={FileText} title="Belum ada laporan"
      description={<>Pilih klien dan bulan. Klien diatur di halaman <Link to="/app/clients" className="text-primary underline underline-offset-4">Klien</Link>, situsnya di halaman tiap situs.</>} action={add} />}

    {!!data?.length && <>
      <div className="hidden rounded-xl border bg-card md:block">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Klien</TableHead><TableHead>Periode</TableHead><TableHead>Link</TableHead><TableHead>Email</TableHead><TableHead>Dibuat</TableHead>
            <TableHead className="w-10"><span className="sr-only">Aksi</span></TableHead>
          </TableRow></TableHeader>
          <TableBody>{data.map(report => <TableRow key={report.id}>
            <TableCell className="max-w-64"><span className="block truncate font-medium" title={report.client_name}>{report.client_name}</span>
              <span className="block text-xs text-muted-foreground">{report.sites} situs</span></TableCell>
            <TableCell>{report.period_label}</TableCell>
            <TableCell>{status(report)}</TableCell>
            <TableCell>{sent(report)}</TableCell>
            <TableCell>{ago(report.created_at)}<span className="block text-xs text-muted-foreground">{report.created_by}</span></TableCell>
            <TableCell>{menu(report)}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </div>
      <div className="space-y-2 md:hidden">{data.map(report => <div key={report.id} className="flex items-start justify-between gap-2 rounded-xl border bg-card p-3">
        <div className="min-w-0 space-y-1 text-sm">
          <span className="block font-medium break-words">{report.client_name} · {report.period_label}</span>
          <div>{status(report)}</div>
          <span className="block text-xs text-muted-foreground">Email: {sent(report)}</span>
        </div>
        {menu(report)}
      </div>)}</div>
    </>}

    {creating && <CreateDialog onClose={() => setCreating(false)} onDone={(report) => {
      setCreating(false)
      toast.success(`Laporan ${report.client_name} ${report.period_label} dibuat.`, { action: { label: 'Buka', onClick: () => window.open(reportPath(report.token), '_blank', 'noopener') } })
    }} />}
    <ConfirmDialog open={!!revoking} onOpenChange={(open) => { if (!open) setRevoking(null) }} destructive confirmLabel="Cabut link"
      title={`Cabut link laporan ${revoking?.client_name ?? ''} ${revoking?.period_label ?? ''}?`}
      description="Link ini langsung tidak bisa dibuka lagi, dan tidak bisa diaktifkan kembali. Buat laporan baru untuk link baru."
      onConfirm={async () => {
        if (!revoking) return
        await request(`/api/reports/${revoking.id}/revoke`, 'POST')
        toast.success('Link laporan dicabut.')
      }} />
    <ConfirmDialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus laporan ${removing?.client_name ?? ''} ${removing?.period_label ?? ''}?`}
      description="Laporan dan link-nya dihapus. Data situs tidak berubah."
      onConfirm={async () => {
        if (!removing) return
        await request(`/api/reports/${removing.id}`, 'DELETE')
        toast.success('Laporan dihapus.')
      }} />
  </div>
}

/** The months to choose from: this one and the twelve before (uptime totals are kept 400 days). */
function months(now = new Date()) {
  const names = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' })
  return Array.from({ length: 13 }, (_, back) => {
    const day = new Date(now.getFullYear(), now.getMonth() - back, 1)
    return { value: `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}`, label: names.format(day) + (back === 0 ? ' (berjalan)' : '') }
  })
}

function CreateDialog({ onClose, onDone }: { onClose: () => void; onDone: (report: ReportSummary) => void }) {
  const { data: clients = [] } = useQuery<Client[]>({ queryKey: ['/api/clients'] })
  const options = months()
  const [client, setClient] = useState('')
  // Last month by default: the usual monthly report.
  const [month, setMonth] = useState(options[1]!.value)
  const picked = clients.find(item => String(item.id) === client)
  return <FormDialog title="Buat laporan" submit="Buat laporan" busyLabel="Membuat…" onClose={onClose}
    description="Angka dihitung sekarang dari data bulan itu dan tidak berubah lagi. Link-nya berlaku 90 hari."
    canSubmit={!!picked && picked.sites > 0}
    onSubmit={async (data) => {
      const body: ReportInput = { client: Number(client), month, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', note: String(data.get('note') ?? '') }
      onDone(await request<ReportSummary>('/api/reports', 'POST', body))
    }}>
    <div className="grid gap-2">
      <Label htmlFor="report-client">Klien</Label>
      <select id="report-client" className={`${selectClass} w-full`} value={client} onChange={(event) => setClient(event.target.value)}>
        <option value="" disabled>Pilih klien</option>
        {clients.map(item => <option key={item.id} value={item.id}>{item.name} ({item.sites} situs)</option>)}
      </select>
      {picked && !picked.sites && <p className="text-xs text-destructive">Klien ini belum punya situs. Pilih kliennya di halaman situs dulu.</p>}
      {!clients.length && <p className="text-xs text-muted-foreground">Belum ada klien. <Link to="/app/clients" className="text-primary underline underline-offset-4">Tambah klien</Link></p>}
    </div>
    <div className="grid gap-2">
      <Label htmlFor="report-month">Bulan</Label>
      <select id="report-month" className={`${selectClass} w-full`} value={month} onChange={(event) => setMonth(event.target.value)}>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
    <div className="grid gap-2">
      <Label htmlFor="report-note">Catatan untuk klien (opsional)</Label>
      <Textarea id="report-note" name="note" rows={4} maxLength={REPORT_LIMITS.note} placeholder="mis. Bulan ini kami juga merapikan plugin yang tidak terpakai." />
    </div>
  </FormDialog>
}
