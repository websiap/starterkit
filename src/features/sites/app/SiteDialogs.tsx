/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, CircleCheck, CircleAlert, Copy, Download, Loader } from 'lucide-react'
import { toast } from 'sonner'
import { SITE_LIMITS, type EnrollTicket, type Site } from '@/features/sites/contract'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { CONNECTOR_ZIP, formatDateTime } from './format'

/** Tambah situs: a name, then the connection code (SPEC section 4, step 1). */
export function AddSiteDialog({ onClose }: { onClose: () => void }) {
  const [ticket, setTicket] = useState<EnrollTicket | null>(null)
  if (ticket) return <CodeDialog ticket={ticket} onClose={onClose} />
  return <FormDialog title="Tambah situs" description="Nama hanya untuk dashboard. Alamat situs dikirim oleh connector saat situs terhubung."
    submit="Buat kode koneksi" busyLabel="Membuat…" onClose={onClose}
    onSubmit={async (data) => setTicket(await request<EnrollTicket>('/api/sites', 'POST', { name: data.get('name') }))}>
    <div className="grid gap-2">
      <Label htmlFor="site-name">Nama situs</Label>
      <Input id="site-name" name="name" required maxLength={SITE_LIMITS.name} placeholder="mis. Toko Batik Sekar" autoComplete="off" autoFocus />
    </div>
  </FormDialog>
}

/** Hubungkan ulang: asks first, since the code replaces the site's key once the connector uses it. */
export function ReconnectDialog({ site, onClose }: { site: Site; onClose: () => void }) {
  const [ticket, setTicket] = useState<EnrollTicket | null>(null)
  if (ticket) return <CodeDialog ticket={ticket} onClose={onClose} />
  return <FormDialog title={`Hubungkan ulang ${site.name}`} submit="Buat kode baru" busyLabel="Membuat…" onClose={onClose}
    description="Membuat kunci dan kode koneksi baru. Riwayat situs tetap. Kunci lama berhenti berlaku setelah connector menerima kode baru; kode yang belum dipakai tidak berlaku lagi."
    onSubmit={async () => setTicket(await request<EnrollTicket>(`/api/sites/${site.id}/code`, 'POST'))}>
    {null}
  </FormDialog>
}

/**
 * The connection code, shown once and valid 30 minutes, with the steps on the WordPress side. It watches the site
 * every 3 seconds while the dialog is open, until the connector has used the code and the site was checked.
 */
export function CodeDialog({ ticket, onClose }: { ticket: EnrollTicket; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const { data: site } = useQuery<Site>({
    queryKey: [`/api/sites/${ticket.site.id}`],
    refetchInterval: (query) => waiting(query.state.data, ticket.public_key) ? 3_000 : false,
  })
  async function copy() {
    try { await navigator.clipboard.writeText(ticket.code); setCopied(true) } catch { toast.error('Tidak bisa menyalin. Salin kode secara manual.') }
  }
  const done = site && !waiting(site, ticket.public_key)
  // The list behind the dialog shows the answer too.
  const queryClient = useQueryClient()
  useEffect(() => { if (done) void queryClient.invalidateQueries({ queryKey: ['/api/sites'] }) }, [done, queryClient])
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Hubungkan {ticket.site.name}</DialogTitle>
        <DialogDescription>Kode ini hanya ditampilkan sekarang, berlaku sampai {formatDateTime(ticket.expires_at)}, dan hanya bisa dipakai sekali.</DialogDescription>
      </DialogHeader>
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li><a className="font-medium text-primary underline underline-offset-4" href={CONNECTOR_ZIP} download><Download className="mr-1 inline size-4 align-text-bottom" />Unduh Connector Jagawp</a>, lalu pasang dan aktifkan di WordPress situs (Plugin › Tambah Baru › Unggah Plugin).</li>
        <li>Buka <b>Pengaturan › Jagawp</b> di WordPress, tempel kode ini, lalu tekan <b>Hubungkan</b>.</li>
      </ol>
      <div className="grid gap-2">
        <Label htmlFor="site-code">Kode koneksi</Label>
        <div className="flex gap-2">
          <Input id="site-code" readOnly value={ticket.code} className="font-mono text-xs" onFocus={(event) => event.currentTarget.select()} />
          <Button variant="outline" size="icon" onClick={copy} aria-label="Salin kode">{copied ? <Check /> : <Copy />}</Button>
        </div>
      </div>
      <div role="status" className="flex items-start gap-2 rounded-lg border p-3 text-sm">
        {!done && <><Loader className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />Menunggu connector di situs…</>}
        {done && !site.error && <><CircleCheck className="mt-0.5 size-4 shrink-0 text-success" />Terhubung: {site.url}</>}
        {done && site.error && <><CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" /><span>Kode diterima, tetapi situs gagal dihubungi: {site.error}</span></>}
      </div>
      <DialogFooter>
        <Button onClick={onClose}>{done ? 'Selesai' : 'Tutup'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

/** Until the connector has used this code and the dashboard has checked the site (enrolment installs the code's key and sets `pending`). */
function waiting(site: Site | undefined, publicKey: string) {
  return !site || site.public_key !== publicKey || site.status === 'pending'
}
