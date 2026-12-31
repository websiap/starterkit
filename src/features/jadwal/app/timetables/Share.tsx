/** @jsxImportSource react */
// The public link: who can see the timetable, copying the address, switching it off, and another address.
import { useState } from 'react'
import { Copy, ExternalLink, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { useSchool } from '../school'

export function Share() {
  const { state: { link, terms, term }, save, change } = useSchool(), [asking, setAsking] = useState(false)
  if (!link) return null
  const address = `${location.origin}/j/${link.code}`, active = terms.find(item => item.active)!
  async function copy() {
    try { await navigator.clipboard.writeText(address); toast.success('Tautan disalin.') } catch { toast.error('Tidak bisa menyalin. Salin alamatnya sendiri.') }
  }
  return <section className="space-y-3" aria-label="Tautan jadwal">
    <label className="flex items-start gap-3"><Switch className="mt-0.5" checked={link.enabled} onCheckedChange={enabled => void save('setLink', { enabled })} aria-label="Tautan jadwal" /><span className="min-w-0 text-sm"><span className="block font-medium">Tautan jadwal {link.enabled ? 'menyala' : 'mati'}</span>
      <span className="text-muted-foreground">{link.enabled ? 'Siapa saja yang punya tautan ini bisa melihat jadwal, tanpa masuk ke aplikasi.' : 'Alamatnya tidak bisa dibuka. Hanya yang punya akun yang bisa melihat jadwal.'}</span></span></label>
    {link.enabled && <div className="flex flex-wrap gap-2"><Input readOnly aria-label="Alamat jadwal" className="min-w-0 flex-1 basis-60" value={address} onFocus={event => event.target.select()} /><Button variant="outline" onClick={() => void copy()}><Copy />Salin</Button><Button asChild variant="outline"><a href={address} target="_blank" rel="noreferrer"><ExternalLink />Buka</a></Button>
      <Button variant="ghost" onClick={() => setAsking(true)}><RefreshCw />Ganti alamat</Button></div>}
    {term !== active.id && <p className="text-sm text-warning">Yang tampil adalah jadwal semester aktif, {active.name}.</p>}
    {asking && <ConfirmDialog open onOpenChange={setAsking} title="Ganti alamat tautan?" description="Alamat yang lama tidak bisa dibuka lagi. Yang sudah menerimanya perlu dikirimi alamat baru." confirmLabel="Ganti alamat" onConfirm={() => change('renewLink', {})} />}
  </section>
}
