/** @jsxImportSource react */
// Templates and the routes that show them: the template list, a new template from a JSON document, and the bindings of
// published templates to public path patterns.
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, FileUp, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { ContentType, ContentTypeSummary } from '@/features/cms/content-types/contract'
import type { Binding, Template, TemplateError, TemplateSummary } from '@/features/cms/templates/contract'
import { DeleteButton } from '@/features/cms/admin/types/DeleteButton'
import { RequestError, date, request } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'
import { ErrorList, TemplateStatusBadge, VIEW_LABEL } from './shared'

const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50'

export default function TemplateList() {
  const { data: templates, error } = useQuery<TemplateSummary[]>({ queryKey: ['/api/admin/templates'] })
  const [creating, setCreating] = useState(false)

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Template</h1>
        <p className="text-sm text-muted-foreground">Template menyusun halaman publik dari node yang aman. Ubah tampilan tanpa menyentuh skema atau isi entri.</p>
      </div>
      <Button onClick={() => setCreating(true)}><FileUp />Template baru</Button>
    </div>
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    <Card className="py-0"><CardContent className="px-0">
      <Table>
        <TableHeader><TableRow><TableHead>Template</TableHead><TableHead>Sumber</TableHead><TableHead>Status</TableHead><TableHead>Diperbarui</TableHead><TableHead><span className="sr-only">Hapus</span></TableHead></TableRow></TableHeader>
        <TableBody>
          {templates?.length === 0 && <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">Belum ada template.</TableCell></TableRow>}
          {templates?.map(template => <TableRow key={template.id}>
            <TableCell><Link className="font-medium hover:text-primary hover:underline" to={`/admin/templates/${template.id}`}>{template.id}</Link></TableCell>
            <TableCell>{template.type} · {VIEW_LABEL[template.view]}</TableCell>
            <TableCell><TemplateStatusBadge status={template.status} /></TableCell>
            <TableCell className="text-muted-foreground">{date.format(new Date(template.updatedAt))}</TableCell>
            <TableCell className="text-right"><DeleteButton path={`/api/admin/templates/${template.id}`} name={`template ${template.id}`} title={`Hapus template “${template.id}”?`} done="Template dihapus.">
              <p>Hanya bisa kalau tidak dipasang di alamat mana pun. Semua revisinya ikut terhapus dan tidak bisa dikembalikan.</p></DeleteButton></TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </CardContent></Card>
    <Bindings templates={templates ?? []} />
    {creating && <NewTemplate onClose={() => setCreating(false)} />}
  </div>
}

async function starter(type: string, view: 'list' | 'detail') {
  const { definition } = await request<ContentType>(`/api/admin/types/${type}`)
  const title = definition.titleField
  const layout = view === 'list'
    ? { type: 'section', children: [{ type: 'list', bind: { items: 'items' }, children: [{ type: 'link', bind: { href: 'item.url', text: `item.${title}` } }] }] }
    : { type: 'section', children: [{ type: 'heading', props: { level: 1 }, bind: { text: `entry.${title}` } }] }
  return JSON.stringify({ formatVersion: 1, id: `${type}-${view === 'list' ? 'daftar' : 'detail'}`, source: { type, view }, layout }, null, 2)
}

/** A new template from a JSON document; a starting document is offered per content type and view. */
function NewTemplate({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { data: types } = useQuery<ContentTypeSummary[]>({ queryKey: ['/api/admin/types'] })
  const [text, setText] = useState('')
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<TemplateError[]>([])
  const [busy, setBusy] = useState(false)

  async function create() {
    setMessage(''); setErrors([])
    let document: unknown
    try { document = JSON.parse(text) } catch { setMessage('Isi bukan JSON yang valid.'); return }
    setBusy(true)
    try {
      const template = await request<Template>('/api/admin/templates', 'POST', document)
      toast.success('Template dibuat sebagai draf.')
      await navigate(`/admin/templates/${template.id}`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Gagal membuat template.')
      if (error instanceof RequestError) setErrors((error.data as { errors?: TemplateError[] }).errors ?? [])
    } finally { setBusy(false) }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Template baru</DialogTitle>
        <DialogDescription>Tempel dokumen template, atau mulai dari kerangka untuk satu tipe konten.</DialogDescription>
      </DialogHeader>
      {types && types.length > 0 && <div className="flex flex-wrap gap-2">
        {types.flatMap(type => (['list', 'detail'] as const).map(view =>
          <Button key={type.id + view} type="button" size="sm" variant="outline" disabled={busy} onClick={() => void starter(type.id, view).then(value => { setText(value); setMessage(''); setErrors([]) })}>{type.label} · {VIEW_LABEL[view]}</Button>))}
      </div>}
      <div className="space-y-2">
        <Label htmlFor="template-document">Dokumen JSON</Label>
        <Textarea id="template-document" className="min-h-72 font-mono text-xs" spellCheck={false} value={text} disabled={busy} onChange={event => setText(event.target.value)} />
      </div>
      {message && <Alert variant="destructive" role="alert"><AlertDescription><p>{message}</p><ErrorList errors={errors} /></AlertDescription></Alert>}
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
        <Button onClick={() => void create()} disabled={busy || !text.trim()}>Buat draf</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

/** Public path patterns and the published template each one shows. */
function Bindings({ templates }: { templates: TemplateSummary[] }) {
  const queryClient = useQueryClient()
  const { data: bindings } = useQuery<Binding[]>({ queryKey: ['/api/admin/bindings'] })
  const published = templates.filter(template => template.publishedRevision !== null)
  const [pattern, setPattern] = useState('')
  const [template, setTemplate] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['/api/admin/bindings'] })

  async function add(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setMessage('')
    try {
      await request('/api/admin/bindings', 'POST', { pattern: pattern.trim(), template })
      toast.success(`Route ${pattern.trim()} aktif.`)
      setPattern('')
      await refresh()
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Gagal menambah route.') }
    finally { setBusy(false) }
  }
  async function remove(binding: Binding) {
    if (!window.confirm(`Hapus route ${binding.pattern}? Halamannya tidak lagi tampil di situs.`)) return
    try { await request(`/api/admin/bindings/${binding.id}`, 'DELETE'); toast.success('Route dihapus.'); await refresh() }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus route.') }
  }

  return <Card>
    <CardHeader>
      <CardTitle>Route publik</CardTitle>
      <CardDescription>Pola path tetap menampilkan template daftar; <code>:slug</code> atau <code>*path</code> (tipe berjenjang) menampilkan template detail. Hanya template yang sudah terbit.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={add}>
        <div className="space-y-2"><Label htmlFor="binding-pattern">Pola path</Label><Input id="binding-pattern" placeholder="/produk/:slug" value={pattern} disabled={busy} onChange={event => setPattern(event.target.value)} /></div>
        <div className="space-y-2"><Label htmlFor="binding-template">Template</Label>
          <select id="binding-template" className={selectClass} value={template} disabled={busy} onChange={event => setTemplate(event.target.value)}>
            <option value="">Pilih…</option>
            {published.map(item => <option key={item.id} value={item.id}>{item.id} ({item.type} · {VIEW_LABEL[item.view]})</option>)}
          </select>
        </div>
        <Button type="submit" disabled={busy || !pattern.trim() || !template}><Plus />Tambah</Button>
      </form>
      {message && <Alert variant="destructive" role="alert"><AlertDescription>{message}</AlertDescription></Alert>}
      <Table>
        <TableHeader><TableRow><TableHead>Pola</TableHead><TableHead>Template</TableHead><TableHead>Dibuat</TableHead><TableHead className="w-0" /></TableRow></TableHeader>
        <TableBody>
          {bindings?.length === 0 && <TableRow><TableCell colSpan={4} className="py-6 text-center text-muted-foreground">Belum ada route.</TableCell></TableRow>}
          {bindings?.map(binding => <TableRow key={binding.id}>
            <TableCell><code>{binding.pattern}</code></TableCell>
            <TableCell><Link className="hover:underline" to={`/admin/templates/${binding.template}`}>{binding.template}</Link> <span className="text-xs text-muted-foreground">{binding.type} · {VIEW_LABEL[binding.view]}</span></TableCell>
            <TableCell className="text-muted-foreground">{date.format(new Date(binding.createdAt))}</TableCell>
            <TableCell><div className="flex justify-end gap-1">
              {!/[:*]/.test(binding.pattern) && <Button variant="ghost" size="sm" asChild><a href={binding.pattern} target="_blank" rel="noreferrer"><ExternalLink />Buka</a></Button>}
              <Button variant="ghost" size="sm" aria-label={`Hapus route ${binding.pattern}`} onClick={() => void remove(binding)}><Trash2 /></Button>
            </div></TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </CardContent>
  </Card>
}
