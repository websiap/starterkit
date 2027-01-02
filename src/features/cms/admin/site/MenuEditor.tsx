/** @jsxImportSource react */
// The header and footer menus (SPEC §7.3): links with one level of sub-items. Nothing changes until "Simpan menu".
import { useState, type DragEvent, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, GripVertical, IndentDecrease, IndentIncrease, Menu, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { MENU_LIMITS, type MenuItem, type MenuTarget, type Menus, type SiteSettings } from '@/features/cms/site/contract'
import { safeUrl } from '@/features/cms/templates/contract'
import { EntryPicker } from '@/features/cms/admin/entries/pickers'
import { RequestError, request, useUnsaved } from '@/ui/shared'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { NativeSelect } from '@/ui/components/native-select'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { SitePreview } from './SitePreview'

type Name = keyof Menus
/** A menu item on screen: `key` keeps its row in place while it moves. */
type Row = { key: number; label: string; target: MenuTarget; children: Row[] }
type Draft = Record<Name, Row[]>
/** What the link dialog knows about an entry the server has not listed yet. */
type Entries = SiteSettings['entries']

let keys = 0
const toRow = (item: MenuItem): Row => ({ key: ++keys, label: item.label, target: item.target, children: (item.children ?? []).map(toRow) })
const toItem = (row: Row): MenuItem => ({ label: row.label, target: row.target, ...(row.children.length ? { children: row.children.map(toItem) } : {}) })
const toDraft = (menus: Menus): Draft => ({ header: menus.header.map(toRow), footer: menus.footer.map(toRow) })
const toMenus = (draft: Draft): Menus => ({ header: draft.header.map(toItem), footer: draft.footer.map(toItem) })
const moved = <T,>(list: T[], from: number, to: number) => {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export default function MenuEditor() {
  const { data, error } = useQuery<SiteSettings>({ queryKey: ['/api/admin/site'] })
  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p className="text-sm text-muted-foreground">Memuat…</p>
  return <MenuForm settings={data} />
}

function MenuForm({ settings }: { settings: SiteSettings }) {
  // Edits live here until saved.
  const [edited, setEdited] = useState<Draft | null>(null)
  const [saved, setSaved] = useState(() => toDraft(settings.menus))
  const [which, setWhich] = useState<Name>('header')
  const [dialog, setDialog] = useState<{ row: Row | null } | null>(null)
  const [removing, setRemoving] = useState<Row | null>(null)
  const [picked, setPicked] = useState<Entries>({})
  const [busy, setBusy] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const draft = edited ?? saved
  const rows = draft[which]
  const dirty = edited !== null
  useUnsaved(dirty, busy)

  const change = (next: Row[]) => setEdited({ ...draft, [which]: next })
  /** The list a row sits in, and its parent when it is a sub-item. */
  const find = (key: number) => {
    for (const [index, row] of rows.entries()) {
      if (row.key === key) return { row, list: rows, index, parent: null }
      const below = row.children.findIndex(child => child.key === key)
      if (below >= 0) return { row: row.children[below]!, list: row.children, index: below, parent: row }
    }
    return null
  }
  const replaceList = (parent: Row | null, list: Row[]) => change(parent ? rows.map(row => row.key === parent.key ? { ...row, children: list } : row) : list)

  function move(key: number, to: number) {
    const found = find(key)
    if (!found || to < 0 || to >= found.list.length || to === found.index) return
    replaceList(found.parent, moved(found.list, found.index, to))
    setAnnouncement(`${found.row.label} dipindah.`)
  }
  function indent(key: number) {
    const found = find(key)
    if (!found || found.parent || !found.index || found.row.children.length) return
    const above = rows[found.index - 1]!
    change(rows.filter(row => row.key !== key).map(row => row.key === above.key ? { ...row, children: [...row.children, found.row] } : row))
    setAnnouncement(`${found.row.label} menjadi submenu ${above.label}.`)
  }
  function outdent(key: number) {
    const found = find(key)
    if (!found?.parent) return
    const next = rows.map(row => row.key === found.parent!.key ? { ...row, children: row.children.filter(child => child.key !== key) } : row)
    next.splice(rows.indexOf(found.parent) + 1, 0, found.row)
    change(next)
    setAnnouncement(`${found.row.label} keluar dari submenu ${found.parent.label}.`)
  }
  function remove(key: number) {
    change(rows.filter(row => row.key !== key).map(row => ({ ...row, children: row.children.filter(child => child.key !== key) })))
  }
  function apply(label: string, target: MenuTarget) {
    const row = dialog?.row
    if (!row) change([...rows, { key: ++keys, label, target, children: [] }])
    else {
      const swap = (item: Row) => item.key === row.key ? { ...item, label, target } : item
      change(rows.map(item => ({ ...swap(item), children: item.children.map(swap) })))
    }
    setDialog(null)
  }

  async function save() {
    setBusy(true)
    try {
      const menus = await request<Menus>('/api/admin/site/menus', 'PUT', toMenus(draft))
      setSaved(toDraft(menus))
      setEdited(null)
      toast.success('Menu disimpan. Pengunjung sudah melihat menu ini.')
    } catch (error) {
      toast.error(error instanceof RequestError ? error.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  const entries = { ...settings.entries, ...picked }
  const describe = (target: MenuTarget) => {
    if (target.kind === 'url') return target.url
    if (target.kind === 'list') return `Daftar ${settings.lists.find(list => list.type === target.type)?.label.toLowerCase() ?? 'yang sudah tidak ada'}`
    const entry = entries[target.id]
    return entry ? `${entry.typeLabel}: ${entry.title}` : 'Konten yang dipilih'
  }
  const count = rows.reduce((total, row) => total + 1 + row.children.length, 0)
  const name = which === 'header' ? 'menu atas' : 'menu bawah'
  const actions = { move, indent, outdent, edit: (row: Row) => setDialog({ row }), remove: (row: Row) => setRemoving(row) }

  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Menu</h1>
      <p className="text-sm text-muted-foreground">Tautan yang dilihat pengunjung di bagian atas dan bawah situs.</p>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={!dirty || busy} onClick={() => void save()}>Simpan menu</Button>
      <Button variant="outline" disabled={!dirty || busy} onClick={() => { setEdited(null); toast('Perubahan dibatalkan.') }}>Batalkan perubahan</Button>
      <p className="text-sm text-muted-foreground" role="status">{dirty ? 'Ada perubahan yang belum disimpan. Situs belum berubah.' : ''}</p>
    </div>
    <div className="grid gap-6 xl:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <Tabs value={which} onValueChange={value => setWhich(value as Name)}>
          <TabsList><TabsTrigger value="header">Menu atas</TabsTrigger><TabsTrigger value="footer">Menu bawah</TabsTrigger></TabsList>
        </Tabs>
        {rows.length === 0
          ? <Card><CardContent className="space-y-1 text-center">
            <Menu className="mx-auto size-6 text-muted-foreground" />
            <p className="font-medium">Menu ini masih kosong</p>
            <p className="text-sm text-muted-foreground">{which === 'header' ? 'Pengunjung hanya melihat nama situs.' : 'Bagian bawah situs tidak punya tautan.'}</p>
          </CardContent></Card>
          : <MenuList rows={rows} nested={false} entries={entries} describe={describe} actions={actions} />}
        <Button variant="outline" disabled={count >= MENU_LIMITS.items} onClick={() => setDialog({ row: null })}><Plus />Tambah tautan ke {name}</Button>
        {count >= MENU_LIMITS.items && <p className="text-sm text-muted-foreground">Satu menu paling banyak berisi {MENU_LIMITS.items} tautan.</p>}
        <p className="sr-only" aria-live="polite">{announcement}</p>
      </div>
      <SitePreview value={{ menus: toMenus(draft) }} />
    </div>
    {dialog && <LinkDialog row={dialog.row} settings={settings} entries={entries} onClose={() => setDialog(null)} onApply={apply}
      onEntry={(id, entry) => setPicked(current => ({ ...current, [id]: entry }))} />}
    <ConfirmDialog open={removing !== null} onOpenChange={open => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus “${removing?.label}” dari menu?`}
      description={`Tautan ini${removing?.children.length ? ` beserta ${removing.children.length} submenunya` : ''} hilang dari menu. Halaman yang dituju tidak ikut terhapus.`}
      onConfirm={() => { if (removing) remove(removing.key) }} />
  </div>
}

type Actions = {
  move: (key: number, to: number) => void
  indent: (key: number) => void
  outdent: (key: number) => void
  edit: (row: Row) => void
  remove: (row: Row) => void
}

function MenuList({ rows, nested, entries, describe, actions }: {
  rows: Row[]; nested: boolean; entries: Entries; describe: (target: MenuTarget) => string; actions: Actions
}) {
  // Dragging is an extra for a mouse: "Naik" and "Turun" do the same.
  const [dragged, setDragged] = useState<number | null>(null)
  const drop = (event: DragEvent, index: number) => {
    event.preventDefault(); event.stopPropagation()
    if (dragged !== null && rows.some(row => row.key === dragged)) actions.move(dragged, index)
    setDragged(null)
  }
  return <ul className={nested ? 'ml-6 space-y-2' : 'space-y-2'}>
    {rows.map((row, index) => {
      const hidden = row.target.kind === 'entry' && entries[row.target.id]?.live === false
      return <li key={row.key} className="space-y-2" onDragOver={event => event.preventDefault()} onDrop={event => drop(event, index)}>
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
          <span draggable aria-hidden="true" title="Seret untuk memindahkan" className="cursor-grab text-muted-foreground"
            onDragStart={event => { event.dataTransfer.setData('text/plain', row.label); setDragged(row.key) }} onDragEnd={() => setDragged(null)}>
            <GripVertical className="size-4" />
          </span>
          <span className="min-w-36 flex-1 wrap-anywhere">
            <span className="block font-medium">{row.label}</span>
            <span className="block text-sm text-muted-foreground">{describe(row.target)}</span>
            {hidden && <Badge variant="outline">Belum terbit, tidak tampil di situs</Badge>}
          </span>
          <span className="flex flex-wrap gap-1">
            <Button variant="ghost" size="sm" disabled={!index} aria-label={`Naik, ${row.label}`} onClick={() => actions.move(row.key, index - 1)}><ArrowUp />Naik</Button>
            <Button variant="ghost" size="sm" disabled={index === rows.length - 1} aria-label={`Turun, ${row.label}`} onClick={() => actions.move(row.key, index + 1)}><ArrowDown />Turun</Button>
            {nested && <Button variant="ghost" size="sm" aria-label={`Keluarkan, ${row.label}`} onClick={() => actions.outdent(row.key)}><IndentDecrease />Keluarkan</Button>}
            {!nested && index > 0 && !row.children.length && <Button variant="ghost" size="sm" aria-label={`Jadikan submenu, ${row.label}`} title="Jadikan bagian dari butir di atasnya" onClick={() => actions.indent(row.key)}><IndentIncrease />Jadikan submenu</Button>}
            <Button variant="ghost" size="icon" aria-label={`Ubah ${row.label}`} title="Ubah" onClick={() => actions.edit(row)}><Pencil /></Button>
            <Button variant="ghost" size="icon" aria-label={`Hapus ${row.label}`} title="Hapus" onClick={() => actions.remove(row)}><Trash2 className="text-destructive" /></Button>
          </span>
        </div>
        {row.children.length > 0 && <MenuList rows={row.children} nested entries={entries} describe={describe} actions={actions} />}
      </li>
    })}
  </ul>
}

function LinkDialog({ row, settings, entries, onClose, onApply, onEntry }: {
  row: Row | null; settings: SiteSettings; entries: Entries
  onClose: () => void; onApply: (label: string, target: MenuTarget) => void; onEntry: (id: number, entry: Entries[number]) => void
}) {
  const current = row?.target
  // The "Menuju" choice: "list:<type>", "entry:<type>", or "url".
  const [choice, setChoice] = useState(() => !current ? '' : current.kind === 'list' ? `list:${current.type}`
    : current.kind === 'url' ? 'url' : `entry:${entries[current.id]?.type ?? settings.linkTypes[0]?.type}`)
  const [entry, setEntry] = useState(current?.kind === 'entry' ? current.id : null)
  const [url, setUrl] = useState(current?.kind === 'url' ? current.url : '')
  const [label, setLabel] = useState(row?.label ?? '')
  const [errors, setErrors] = useState<{ target?: string; url?: string; label?: string }>({})
  const [chosen, setChosen] = useState<{ title: string; live: boolean } | null>(null)
  const [kind, type = ''] = choice.split(':')
  const typeLabel = settings.linkTypes.find(item => item.type === type)?.label ?? 'Konten'

  function submit(event: FormEvent) {
    event.preventDefault()
    const next: typeof errors = {}
    if (!choice) next.target = 'Pilih tujuan tautan.'
    else if (kind === 'entry' && entry === null) next.target = `Pilih ${typeLabel.toLowerCase()} yang dituju.`
    if (kind === 'url' && !safeUrl(url.trim())) next.url = 'Alamat harus diawali https://, mailto:, tel:, atau “/”.'
    if (!label.trim()) next.label = 'Nama di menu wajib diisi.'
    setErrors(next)
    if (Object.keys(next).length) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[role="dialog"] [aria-invalid="true"]')?.focus())
      return
    }
    if (kind === 'entry' && chosen) onEntry(entry!, { ...chosen, type, typeLabel })
    onApply(label.trim(), kind === 'url' ? { kind, url: url.trim() } : kind === 'list' ? { kind, type } : { kind: 'entry', id: entry! })
  }

  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{row ? 'Ubah tautan' : 'Tambah tautan'}</DialogTitle>
        <DialogDescription>Situs berubah setelah menu disimpan.</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" noValidate onSubmit={submit}>
        <div className="space-y-2">
          <Label htmlFor="link-target">Menuju</Label>
          <NativeSelect id="link-target" value={choice} aria-invalid={!!errors.target} onChange={event => {
            const value = event.target.value
            setChoice(value); setEntry(null); setErrors({})
            const list = settings.lists.find(item => value === `list:${item.type}`)
            if (list && !label) setLabel(list.label)
          }}>
            <option value="">Pilih tujuan…</option>
            <optgroup label="Daftar">{settings.lists.map(item => <option key={item.type} value={`list:${item.type}`}>Daftar {item.label.toLowerCase()}</option>)}</optgroup>
            <optgroup label="Konten">{settings.linkTypes.map(item => <option key={item.type} value={`entry:${item.type}`}>Satu {item.label.toLowerCase()}</option>)}</optgroup>
            <optgroup label="Lainnya"><option value="url">Alamat web lain</option></optgroup>
          </NativeSelect>
          {errors.target && <p className="text-sm text-destructive">{errors.target}</p>}
        </div>
        {kind === 'entry' && <div className="space-y-2">
          <Label htmlFor="link-entry">{typeLabel}</Label>
          <EntryPicker key={type} id="link-entry" typeId={type} value={entry} invalid={!!errors.target} onChange={setEntry}
            onPick={(title, live) => { setChosen({ title, live }); if (!label) setLabel(title.slice(0, MENU_LIMITS.label)) }} />
        </div>}
        {kind === 'url' && <div className="space-y-2">
          <Label htmlFor="link-url">Alamat web</Label>
          <Input id="link-url" placeholder="https://…" value={url} aria-invalid={!!errors.url} onChange={event => { setUrl(event.target.value); setErrors({}) }} />
          {errors.url && <p className="text-sm text-destructive">{errors.url}</p>}
        </div>}
        <div className="space-y-2">
          <Label htmlFor="link-label">Nama di menu</Label>
          <Input id="link-label" maxLength={MENU_LIMITS.label} value={label} aria-invalid={!!errors.label} onChange={event => { setLabel(event.target.value); setErrors({}) }} />
          {errors.label && <p className="text-sm text-destructive">{errors.label}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Batal</Button>
          <Button type="submit">{row ? 'Terapkan' : 'Tambahkan'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
