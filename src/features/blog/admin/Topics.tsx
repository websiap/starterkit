/** @jsxImportSource react */
// Categories and tags: list, create, rename, delete. Deleting keeps the posts.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { LIMITS, type Category, type FieldErrors, type Tag } from '@/features/blog/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { Field, fieldsOf } from './shared'

type Kind = 'category' | 'tag'
type Topic = (Category | Tag) & { description?: string }
type Form = { name: string; slug: string; description: string }

const TEXT = {
  category: { endpoint: '/api/admin/categories', title: 'Kategori', description: 'Satu kategori per artikel. Kategori tanpa artikel terbit tidak tampil di situs.', noun: 'kategori', path: '/kategori/', max: LIMITS.category },
  tag: { endpoint: '/api/admin/tags', title: 'Tag', description: 'Tag baru juga dibuat saat menulis artikel. Tag tanpa artikel terbit tidak tampil di situs.', noun: 'tag', path: '/tag/', max: LIMITS.tag },
} as const

export const Categories = () => <Topics kind="category" />
export const Tags = () => <Topics kind="tag" />

function Topics({ kind }: { kind: Kind }) {
  const text = TEXT[kind]
  const { data, error } = useQuery<Topic[]>({ queryKey: [text.endpoint] })
  const [editing, setEditing] = useState<Topic | 'new' | null>(null)
  const [removing, setRemoving] = useState<Topic | null>(null)

  async function remove(topic: Topic) {
    await request(`${text.endpoint}/${topic.id}`, 'DELETE')
    toast.success(`${text.title} “${topic.name}” dihapus.`)
  }

  return <div className="space-y-6">
    <PageHeader title={text.title} description={text.description}
      actions={<Button onClick={() => setEditing('new')}><Plus />Tambah {text.noun}</Button>} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {data && !data.length && <EmptyState title={`Belum ada ${text.noun}.`} action={<Button variant="outline" onClick={() => setEditing('new')}><Plus />Tambah {text.noun}</Button>} />}
    {data && data.length > 0 && <>
      <ul role="list" className="divide-y rounded-md border bg-card sm:hidden">
        {data.map((topic) => <li key={topic.id} className="space-y-1.5 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="break-words text-sm font-medium leading-snug">{topic.name}</p>
              <p className="break-words text-xs text-muted-foreground">{text.path}{topic.slug}</p>
            </div>
            <div className="-mt-1 -mr-2 shrink-0"><RowActions label={`Aksi untuk ${topic.name}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setEditing(topic) }]}
              danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(topic) }]} /></div>
          </div>
          <p className="text-xs tabular-nums text-muted-foreground">{topic.post_count} artikel</p>
        </li>)}
      </ul>
      <Card className="hidden sm:block"><CardContent>
        <Table>
          <TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Alamat</TableHead><TableHead className="text-right">Artikel</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
          <TableBody>{data.map((topic) => <TableRow key={topic.id}>
            <TableCell className="font-medium">{topic.name}</TableCell>
            <TableCell className="text-muted-foreground">{text.path}{topic.slug}</TableCell>
            <TableCell className="text-right tabular-nums">{topic.post_count}</TableCell>
            <TableCell><RowActions label={`Aksi untuk ${topic.name}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setEditing(topic) }]}
              danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(topic) }]} /></TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </CardContent></Card>
    </>}
    {editing !== null && <TopicSheet kind={kind} topic={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus ${text.noun} “${removing?.name ?? ''}”?`}
      description={`Artikelnya tetap ada${kind === 'category' ? ' dan menjadi tanpa kategori' : ', tanpa tag ini'}. Alamat ${text.path}${removing?.slug ?? ''} akan menampilkan 404.`}
      onConfirm={() => removing && remove(removing)} />
  </div>
}

function TopicSheet({ kind, topic, onClose }: { kind: Kind; topic: Topic | null; onClose: () => void }) {
  const text = TEXT[kind]
  const initial: Form = { name: topic?.name ?? '', slug: topic?.slug ?? '', description: topic?.description ?? '' }
  const [form, setForm] = useState(initial)
  const [fields, setFields] = useState<FieldErrors>({})
  const [busy, setBusy] = useState(false)

  async function submit() {
    setBusy(true)
    try {
      const body = kind === 'category' ? form : { name: form.name, slug: form.slug }
      await request(topic ? `${text.endpoint}/${topic.id}` : text.endpoint, topic ? 'PUT' : 'POST', body)
      toast.success(`${text.title} tersimpan.`)
      onClose()
    } catch (failure) {
      setFields(fieldsOf(failure))
      if (!Object.keys(fieldsOf(failure)).length) toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.')
    } finally {
      setBusy(false)
    }
  }

  return <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title={topic ? `Ubah ${text.noun}` : `Tambah ${text.noun}`}
    dirty={JSON.stringify(form) !== JSON.stringify(initial)} busy={busy} onSubmit={() => void submit()}>
    <Field id="topic-name" label="Nama" error={fields.name}>
      <Input id="topic-name" autoFocus maxLength={text.max} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
    </Field>
    <Field id="topic-slug" label="Alamat" error={fields.slug} hint={`${text.path}${form.slug || '…'}. Kosongkan untuk dibuat dari nama.${topic ? ' Mengubahnya membuat alamat lama 404.' : ''}`}>
      <Input id="topic-slug" maxLength={LIMITS.slug} value={form.slug} onChange={(event) => setForm({ ...form, slug: event.target.value })} />
    </Field>
    {kind === 'category' && <Field id="topic-description" label="Deskripsi" error={fields.description} hint="Opsional. Tampil di halaman kategori.">
      <Textarea id="topic-description" maxLength={LIMITS.description} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
    </Field>}
  </FormSheet>
}
