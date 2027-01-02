/** @jsxImportSource react */
// What follows making a type, or giving it pages: its list is not linked from the site yet (SPEC §7.6).
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { SiteSettings } from '@/features/cms/site/contract'
import { RequestError, request } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'

type Props = { id: string; label: string; word: string; address: string | null; created: boolean }

export function CreatedPanel({ id, label, word, address, created }: Props) {
  const { data: site } = useQuery<SiteSettings>({ queryKey: ['/api/admin/site'], enabled: address !== null })
  const linked = site?.menus.header.some(item => [item, ...(item.children ?? [])].some(link => link.target.kind === 'list' && link.target.type === id))

  async function add() {
    if (!site) return
    try {
      await request('/api/admin/site/menus', 'PUT', { ...site.menus, header: [...site.menus.header, { label, target: { kind: 'list', type: id } }] })
      toast.success('Ditambahkan ke menu atas. Urutannya bisa diubah di layar Menu.')
    } catch (error) { toast.error(error instanceof RequestError ? error.message : 'Belum bisa ditambahkan. Coba lagi.') }
  }

  return <Alert className="mb-4" role="status"><AlertDescription className="space-y-3">
    <p className="font-medium text-foreground">{created ? `“${label}” sudah dibuat.` : `Halaman ${label} sudah disiapkan.`}</p>
    {address !== null && <p>Halaman daftarnya ada di <a className="underline" href={`/${address}`} target="_blank" rel="noreferrer">/{address}</a>.{linked ? '' : ' Pengunjung belum melihat tautan ke sana.'}</p>}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" asChild><Link to={`/admin/types/${id}/new`}>Tambah {word} pertama</Link></Button>
      {address !== null && site && <Button size="sm" variant="outline" disabled={linked} onClick={() => void add()}>{linked ? '✓ Ada di menu atas' : `Tambahkan “${label}” ke menu atas`}</Button>}
    </div>
  </AlertDescription></Alert>
}
