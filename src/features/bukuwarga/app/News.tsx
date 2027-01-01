/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, Eye, EyeOff, Megaphone, Pencil, Plus, RefreshCw, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { longDate, monthName, type Announcement, type LinkSettings } from '../contract'
import { ErrorBox, Field, Load, copyText, linkUrl, shareWa } from './bits'
import { useCash } from './Cash'
import { useMe } from './me'
import { GREETINGS, TEMPLATES, cashValues, compose } from './templates'

const URL_NEWS = '/api/bukuwarga/announcements'

export default function News() {
  const { can } = useMe()
  const [editing, setEditing] = useState<Announcement | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Announcement | null>(null)
  const show = (row: Announcement) => void request(`${URL_NEWS}/${row.id}`, 'PUT', { title: row.title, body: row.body, published: !row.published })
    .then(() => toast.success(row.published ? 'Tidak tampil lagi di link warga.' : 'Tampil di link warga.'), (error: Error) => toast.error(error.message))
  const add = can('news') && <Button onClick={() => setEditing('new')}><Plus />Tulis pengumuman</Button>
  return <div className="space-y-6">
    <PageHeader title="Pengumuman" description="Mulai dari contoh, ubah seperlunya, lalu kirim lewat WhatsApp atau tampilkan di link warga." actions={add} />
    <Load<{ items: Announcement[] }> url={URL_NEWS}>{({ items }) => items.length === 0 ? <EmptyState icon={Megaphone} title="Belum ada pengumuman." description="Ada delapan contoh, dari kerja bakti sampai kabar duka." action={add} />
      : <ul className="grid items-start gap-4 lg:grid-cols-2">{items.map(row => <li key={row.id} className="rounded-lg border bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><h2 className="break-words font-semibold">{row.title}</h2><p className="text-xs text-muted-foreground">{longDate(row.at)}{row.by && `, ${row.by}`}</p></div>
          <RowActions label={`Aksi untuk ${row.title}`} actions={[
            { label: 'Kirim ke WA', icon: Send, onSelect: () => shareWa(row.body) },
            { label: 'Salin teks', icon: Copy, onSelect: () => copyText(row.body, 'Teks disalin.') },
            { label: 'Ubah', icon: Pencil, hidden: !can('news'), onSelect: () => setEditing(row) },
            { label: row.published ? 'Sembunyikan dari link' : 'Tampilkan di link', icon: row.published ? EyeOff : Eye, hidden: !can('news'), onSelect: () => show(row) },
          ]} danger={[{ label: 'Hapus', icon: Trash2, hidden: !can('news'), onSelect: () => setDeleting(row) }]} />
        </div>
        {row.published && <Badge variant="secondary" className="mt-2">Tampil di link warga</Badge>}
        <p className="mt-3 line-clamp-6 whitespace-pre-line break-words text-sm">{row.body}</p>
      </li>)}</ul>}</Load>
    {editing && <Editor row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={deleting !== null} onOpenChange={open => { if (!open) setDeleting(null) }} destructive title={`Hapus "${deleting?.title}"?`} description="Pengumuman juga hilang dari link warga. Pesan yang sudah dikirim di WhatsApp tidak terhapus." confirmLabel="Hapus" onConfirm={() => request(`${URL_NEWS}/${deleting!.id}`, 'DELETE')} />
  </div>
}

function Editor({ row, onClose }: { row: Announcement | null; onClose: () => void }) {
  const { me, today } = useMe()
  const cash = useCash()
  const { data: link } = useQuery<LinkSettings>({ queryKey: ['/api/bukuwarga/link'] })
  const [templateId, setTemplateId] = useState('')
  const [greeting, setGreeting] = useState('salam')
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [title, setTitle] = useState(row?.title ?? '')
  /** The text as edited by hand, or null while the template writes it. */
  const [own, setOwn] = useState<string | null>(row?.body ?? '')
  const [published, setPublished] = useState(row?.published ?? false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const template = TEMPLATES.find(item => item.id === templateId)
  const values: Record<string, string> = { bulan: today && monthName(today), link: link ? linkUrl(link.token) : '', ...(cash && cashValues(cash)), ...typed }
  const body = own ?? (template ? compose(template, values, greeting, me?.community.name ?? '') : '')
  function choose(id: string) {
    const next = TEMPLATES.find(item => item.id === id)
    setTemplateId(id); setTyped({}); setOwn(next ? null : body)
    if (next) setTitle(next.title)
  }
  async function save() {
    setBusy(true); setError('')
    try {
      await request(row ? `${URL_NEWS}/${row.id}` : URL_NEWS, row ? 'PUT' : 'POST', { title, body, published })
      toast.success('Pengumuman disimpan.'); onClose()
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy(false) }
  }
  return <FormSheet open wide onOpenChange={open => { if (!open) onClose() }} title={row ? 'Ubah pengumuman' : 'Tulis pengumuman'} dirty={title !== (row?.title ?? '') || body !== (row?.body ?? '') || published !== (row?.published ?? false)} busy={busy} onSubmit={() => void save()}
    footer={<div className="flex gap-2"><Button type="button" variant="outline" disabled={!body} onClick={() => copyText(body, 'Teks disalin.')}><Copy />Salin</Button><Button type="button" variant="outline" disabled={!body} onClick={() => shareWa(body)}><Send />WA</Button></div>}>
    <ErrorBox message={error} />
    {!row && <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Contoh" htmlFor="template"><NativeSelect id="template" value={templateId} onChange={e => choose(e.target.value)}><option value="">Tulis sendiri</option>{TEMPLATES.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</NativeSelect></Field>
      {template && <Field label="Salam pembuka" htmlFor="greeting"><NativeSelect id="greeting" value={greeting} disabled={own !== null} onChange={e => setGreeting(e.target.value)}>{GREETINGS.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</NativeSelect></Field>}
    </div>}
    {template && own === null && <div className="grid gap-4 sm:grid-cols-2">{template.fields.map(field => <Field key={field.key} label={field.label} htmlFor={`f-${field.key}`} className={field.type === 'textarea' ? 'sm:col-span-2' : ''}>
      {field.type === 'textarea'
        ? <Textarea id={`f-${field.key}`} rows={3} placeholder={field.placeholder} value={values[field.key] ?? ''} onChange={e => setTyped({ ...typed, [field.key]: e.target.value })} />
        : <Input id={`f-${field.key}`} type={field.type ?? 'text'} placeholder={field.placeholder} value={values[field.key] ?? ''} onChange={e => setTyped({ ...typed, [field.key]: e.target.value })} />}
    </Field>)}</div>}
    <Field label="Judul" htmlFor="title"><Input id="title" required maxLength={100} value={title} onChange={e => setTitle(e.target.value)} /></Field>
    <Field label="Teks" htmlFor="body" hint={template && own === null ? 'Ditulis dari isian di atas. Boleh diubah langsung.' : 'Tulis *kata* untuk huruf tebal.'}><Textarea id="body" required rows={14} maxLength={4000} value={body} onChange={e => setOwn(e.target.value)} /></Field>
    {template && own !== null && <Button type="button" size="sm" variant="ghost" onClick={() => setOwn(null)}><RefreshCw />Tulis ulang dari isian</Button>}
    <div className="flex items-center justify-between gap-4 rounded-md border p-3"><div><Label htmlFor="published">Tampilkan di link warga</Label><p className="text-xs text-muted-foreground">Siapa pun yang memegang link bisa membacanya, termasuk nama dan nomor yang ditulis di teks.</p></div><Switch id="published" checked={published} onCheckedChange={setPublished} /></div>
  </FormSheet>
}
