/** @jsxImportSource react */
import { useState } from 'react'
import { Copy, ExternalLink, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import type { LinkSettings } from '../contract'
import { Load, Section, linkUrl } from './bits'

const URL_LINK = '/api/bukuwarga/link'

export default function LinkPage() {
  const [asking, setAsking] = useState(false)
  const save = (showCash: boolean) => void request(URL_LINK, 'PUT', { showCash }).then(() => toast.success('Pilihan disimpan.'), (error: Error) => toast.error(error.message))
  return <div className="space-y-6">
    <PageHeader title="Link warga" description="Satu link untuk dibagikan di grup warga, tanpa akun. Nama, nomor telepon, dan tunggakan tidak pernah tampil di sana." />
    <Load<LinkSettings> url={URL_LINK}>{link => <div className="max-w-2xl space-y-6">
      <Section title="Alamat">
        <div className="flex flex-wrap gap-2">
          <Input readOnly aria-label="Link warga" className="min-w-0 flex-1 basis-60" value={linkUrl(link.token)} onFocus={e => e.target.select()} />
          <Button variant="outline" onClick={() => void navigator.clipboard.writeText(linkUrl(link.token)).then(() => toast.success('Link disalin.'), () => toast.error('Link tidak bisa disalin.'))}><Copy />Salin</Button>
          <Button asChild variant="outline"><a href={`/w/${link.token}`} target="_blank" rel="noreferrer"><ExternalLink />Buka</a></Button>
        </div>
      </Section>
      <Section title="Yang tampil">
        <div className="flex items-center justify-between gap-4"><div><Label htmlFor="show-cash">Ringkasan kas</Label><p className="text-sm text-muted-foreground">Saldo, pemasukan, dan pengeluaran per kategori. Perubahan bisa butuh satu menit untuk tampil.</p></div>
          <Switch id="show-cash" checked={link.showCash} onCheckedChange={save} /></div>
      </Section>
      <Section title="Ganti link" description="Pakai bila link tersebar ke luar warga. Link lama berhenti dan semua warga perlu membuka link baru.">
        <Button variant="destructive" onClick={() => setAsking(true)}><RefreshCw />Ganti link</Button>
      </Section>
    </div>}</Load>
    <ConfirmDialog open={asking} onOpenChange={setAsking} destructive title="Ganti link warga?" description="Link lama langsung tidak berlaku. Kode rumah tetap sama." confirmLabel="Ganti link" onConfirm={async () => { await request(`${URL_LINK}/replace`, 'POST', {}); toast.success('Link diganti. Bagikan link baru ke warga.') }} />
  </div>
}
