/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'

type Item = { id: number; name: string; active: boolean }
type Dialog = { kind: 'create' } | { kind: 'edit'; item: Item }

/** Name-only catalog records (categories, modifiers): add, rename, archive and restore. */
export default function NamedPanel({ url, listKey, title, description, noun, hideHeading = false }: { url: string; listKey: 'categories' | 'modifiers'; title: string; description: string; noun: string; hideHeading?: boolean }) {
  const list = useQuery<Record<string, Item[]>>({ queryKey: [url] })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const items = list.data?.[listKey]
  async function setActive(item: Item, active: boolean) {
    try { await request(`${url}/${item.id}`, 'PUT', { active }); toast.success(active ? `${item.name} diaktifkan kembali.` : `${item.name} diarsipkan.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan perubahan.') }
  }
  return <section className="space-y-3" aria-labelledby={hideHeading ? undefined : `${listKey}-title`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        {!hideHeading && <h2 id={`${listKey}-title`} className="text-lg font-semibold">{title}</h2>}
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Button onClick={() => setDialog({ kind: 'create' })} disabled={!items}><Plus />Tambah {noun}</Button>
    </div>
    {list.isPending && <Skeleton className="h-24 w-full" />}
    {list.isError && <Alert variant="destructive" role="alert"><AlertDescription>{list.error.message}</AlertDescription></Alert>}
    {items && <Table>
      <TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
      <TableBody>
        {!items.length && <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">Belum ada {noun}.</TableCell></TableRow>}
        {items.map((item) => <TableRow key={item.id}>
          <TableCell className="font-medium">{item.name}</TableCell>
          <TableCell><Badge variant={item.active ? 'outline' : 'secondary'}>{item.active ? 'Aktif' : 'Diarsipkan'}</Badge></TableCell>
          <TableCell className="text-right"><span className="inline-flex gap-1">
            <Button variant="ghost" size="icon" className="size-10" aria-label={`Ubah ${noun} ${item.name}`} onClick={() => setDialog({ kind: 'edit', item })}><Pencil /></Button>
            <Button variant="ghost" size="icon" className="size-10" aria-label={`${item.active ? 'Arsipkan' : 'Aktifkan kembali'} ${noun} ${item.name}`} onClick={() => void setActive(item, !item.active)}>{item.active ? <Archive /> : <ArchiveRestore />}</Button>
          </span></TableCell>
        </TableRow>)}
      </TableBody>
    </Table>}
    {dialog && <FormDialog title={dialog.kind === 'create' ? `Tambah ${noun}` : `Ubah ${noun} ${dialog.item.name}`} description={`Nama ${noun} unik di perusahaan ini.`} submit={dialog.kind === 'create' ? 'Tambah' : 'Simpan'} busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => {
        if (dialog.kind === 'create') await request(url, 'POST', { name: data.get('name') })
        else await request(`${url}/${dialog.item.id}`, 'PUT', { name: data.get('name') })
        toast.success(`${data.get('name')} disimpan.`); setDialog(null)
      }}>
      <div className="space-y-2"><Label htmlFor={`${listKey}-name`}>Nama</Label><Input id={`${listKey}-name`} name="name" required maxLength={50} defaultValue={dialog.kind === 'edit' ? dialog.item.name : ''} autoComplete="off" /></div>
    </FormDialog>}
  </section>
}
