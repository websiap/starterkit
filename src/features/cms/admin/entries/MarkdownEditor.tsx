/** @jsxImportSource react */
// The control of a Markdown field (SPEC §7.2): a visual editor, or plain text when the editor would change what the
// text shows. The stored text is handed back untouched until something is edited. Loaded only by the entry screen.
import { useEffect, useState, type FormEvent } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import { Bold, ImagePlus, Italic, Link as LinkIcon, List, ListOrdered, Quote, Table, type LucideIcon } from 'lucide-react'
import { editedMarkdown, visualDocument, type Doc } from '@/features/cms/markdown/document'
import { extensions } from '@/features/cms/markdown/schema'
import { mediaIdOf } from '@/features/cms/markdown/render'
import { MediaGrid } from '@/features/cms/admin/media/MediaLibrary'
import { mediaUrl } from '@/features/cms/admin/media/upload'
import type { MediaItem } from '@/features/cms/media/contract'
import { safeUrl } from '@/features/cms/templates/contract'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { cn } from '@/ui/utils'

export type MarkdownEditorProps = {
  id: string
  value: string
  disabled: boolean
  invalid: boolean
  describedBy?: string
  onChange: (value: string) => void
}

/** It reads `value` once: give it a new `key` to load another text. */
export default function MarkdownEditor(props: MarkdownEditorProps) {
  const [source] = useState(() => ({ text: props.value, doc: visualDocument(props.value) }))
  if (source.doc) return <Visual {...props} source={source.text} opened={source.doc} />
  return <div className="space-y-2">
    <p className="text-xs text-muted-foreground" role="note">Tulisan ini memakai format yang belum bisa disunting secara visual, jadi dibuka sebagai teks biasa supaya tidak berubah.</p>
    <Textarea id={props.id} aria-labelledby={`${props.id}-label`} className="min-h-64 font-mono text-sm" value={props.value} disabled={props.disabled} aria-invalid={props.invalid} aria-describedby={props.describedBy} onChange={event => props.onChange(event.target.value)} />
  </div>
}

/** How the text reads while it is written. */
const PROSE = [
  'min-h-64 px-3 py-2 text-sm leading-relaxed break-words outline-none [&_p]:my-2 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:mt-5 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold',
  '[&_h3]:mt-4 [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-semibold [&_:is(h4,h5,h6)]:font-semibold [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li_p]:my-0.5',
  '[&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_a]:text-primary [&_a]:underline [&_hr]:my-4',
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:p-0',
  '[&_img]:my-3 [&_img]:block [&_img]:h-auto [&_img]:max-h-80 [&_img]:max-w-full [&_img]:rounded [&_img.ProseMirror-selectednode]:ring-2 [&_img.ProseMirror-selectednode]:ring-ring',
  '[&_.tableWrapper]:overflow-x-auto [&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_:is(td,th)]:min-w-20 [&_:is(td,th)]:border [&_:is(td,th)]:px-2 [&_:is(td,th)]:py-1 [&_:is(td,th)]:align-top [&_th]:bg-muted [&_th]:text-left [&_.selectedCell]:bg-accent',
].join(' ')

function Visual({ id, source, opened, disabled, invalid, describedBy, onChange }: MarkdownEditorProps & { source: string; opened: Doc }) {
  const [link, setLink] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const editor = useEditor({
    extensions,
    content: opened,
    editorProps: { attributes: { id, class: cn(PROSE), role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': `${id}-label`, 'aria-invalid': String(invalid), ...(describedBy ? { 'aria-describedby': describedBy } : {}) } },
    onUpdate: ({ editor }) => onChange(editedMarkdown(source, opened, editor.getJSON() as Doc)),
  })
  useEffect(() => { editor?.setEditable(!disabled, false) }, [editor, disabled])
  useEffect(() => {
    // Until the editor is on the page it has no view to reach (and counts as destroyed); it starts with these values.
    if (!editor || editor.isDestroyed) return
    const dom = editor.view.dom
    dom.setAttribute('aria-invalid', String(invalid))
    if (describedBy) dom.setAttribute('aria-describedby', describedBy)
    else dom.removeAttribute('aria-describedby')
  }, [editor, invalid, describedBy])
  if (!editor) return <div className="min-h-64 rounded-md border border-input" />

  function saveLink(href: string | null) {
    const chain = editor.chain().focus().extendMarkRange('link')
    if (!href) chain.unsetLink().run()
    else if (editor.state.selection.empty && !editor.isActive('link')) chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
    else chain.setLink({ href }).run()
    setLink(null)
  }
  return <div className={cn('rounded-md border border-input bg-background shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50', invalid && 'border-destructive')}>
    <Toolbar editor={editor} disabled={disabled} onLink={() => setLink(String(editor.getAttributes('link').href ?? ''))} onImage={() => setPicking(true)} />
    <EditorContent editor={editor} />
    <ImageTexts editor={editor} id={id} disabled={disabled} />
    <Dialog open={picking} onOpenChange={setPicking}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>Sisipkan gambar</DialogTitle><DialogDescription>Pilih dari pustaka media atau unggah gambar baru.</DialogDescription></DialogHeader>
        <MediaGrid selected={null} onPick={(item: MediaItem) => { editor.chain().focus().setImage({ src: `/media/${item.id}`, alt: '' }).run(); setPicking(false) }} />
      </DialogContent>
    </Dialog>
    {link !== null && <LinkDialog href={link} onSave={saveLink} onClose={() => setLink(null)} />}
  </div>
}

/** The images of the text, each with its alternative text. */
function ImageTexts({ editor, id, disabled }: { editor: Editor; id: string; disabled: boolean }) {
  const images = useEditorState({ editor, selector: ({ editor }) => {
    const found: { position: number; media: number | null; alt: string }[] = []
    editor.state.doc.descendants((node, position) => { if (node.type.name === 'image') found.push({ position, media: mediaIdOf(node.attrs.src), alt: String(node.attrs.alt ?? '') }) })
    return found
  } })
  if (!images.length) return null
  function describe(position: number, alt: string) {
    const node = editor.state.doc.nodeAt(position)
    if (node) editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...node.attrs, alt }))
  }
  return <ul className="space-y-2 border-t p-3" aria-label="Gambar di dalam tulisan">
    {images.map((image, index) => <li key={index} className="flex items-center gap-3">
      {image.media !== null && <img src={mediaUrl(image.media)} alt="" className="size-12 shrink-0 rounded object-cover" />}
      <div className="min-w-0 flex-1 space-y-1">
        <Label htmlFor={`${id}-alt-${index}`} className="text-xs">Keterangan gambar {index + 1}</Label>
        <Input id={`${id}-alt-${index}`} value={image.alt} maxLength={300} disabled={disabled} placeholder="Apa yang terlihat di gambar ini?" onChange={event => describe(image.position, event.target.value)} />
      </div>
    </li>)}
  </ul>
}

type Tool = { icon: LucideIcon; label: string; active: string; run: (editor: Editor) => void }
const TOOLS: Tool[] = [
  { icon: Bold, label: 'Tebal', active: 'bold', run: editor => { editor.chain().focus().toggleBold().run() } },
  { icon: Italic, label: 'Miring', active: 'italic', run: editor => { editor.chain().focus().toggleItalic().run() } },
  { icon: List, label: 'Daftar poin', active: 'bulletList', run: editor => { editor.chain().focus().toggleBulletList().run() } },
  { icon: ListOrdered, label: 'Daftar bernomor', active: 'orderedList', run: editor => { editor.chain().focus().toggleOrderedList().run() } },
  { icon: Quote, label: 'Kutipan', active: 'blockquote', run: editor => { editor.chain().focus().toggleBlockquote().run() } },
]
const TABLE_ACTIONS: { label: string; run: (editor: Editor) => void }[] = [
  { label: 'Tambah baris', run: editor => { editor.chain().focus().addRowAfter().run() } },
  { label: 'Tambah kolom', run: editor => { editor.chain().focus().addColumnAfter().run() } },
  { label: 'Hapus baris', run: editor => { editor.chain().focus().deleteRow().run() } },
  { label: 'Hapus kolom', run: editor => { editor.chain().focus().deleteColumn().run() } },
  { label: 'Hapus tabel', run: editor => { editor.chain().focus().deleteTable().run() } },
]

function ToolButton({ icon: Icon, label, active, disabled, onClick }: { icon: LucideIcon; label: string; active?: boolean; disabled: boolean; onClick: () => void }) {
  return <Button type="button" variant={active ? 'secondary' : 'ghost'} size="icon" className="size-8" aria-label={label} title={label} aria-pressed={active} disabled={disabled}
    onMouseDown={event => event.preventDefault()} onClick={onClick}><Icon /></Button>
}

function Toolbar({ editor, disabled, onLink, onImage }: { editor: Editor; disabled: boolean; onLink: () => void; onImage: () => void }) {
  // Only the toolbar draws again as the cursor moves.
  const state = useEditorState({ editor, selector: ({ editor }) => ({
    level: editor.isActive('heading') ? Number(editor.getAttributes('heading').level) : 0,
    active: [...TOOLS.map(tool => tool.active), 'link', 'table'].filter(name => editor.isActive(name)),
  }) })
  function style(level: string) {
    const chain = editor.chain().focus()
    if (level === '2' || level === '3') chain.setHeading({ level: Number(level) as 2 | 3 }).run()
    else chain.setParagraph().run()
  }
  const inTable = state.active.includes('table')
  return <div role="toolbar" aria-label="Format teks" className="sticky top-14 z-[5] flex flex-wrap items-center gap-0.5 rounded-t-md border-b bg-card p-1">
    <select aria-label="Jenis paragraf" className="h-8 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" value={String(state.level)} disabled={disabled} onChange={event => style(event.target.value)}>
      <option value="0">Teks biasa</option>
      <option value="2">Judul besar</option>
      <option value="3">Judul kecil</option>
      {![0, 2, 3].includes(state.level) && <option value={String(state.level)}>Judul lain</option>}
    </select>
    {TOOLS.map(tool => <ToolButton key={tool.label} icon={tool.icon} label={tool.label} active={state.active.includes(tool.active)} disabled={disabled} onClick={() => tool.run(editor)} />)}
    <ToolButton icon={LinkIcon} label="Tautan" active={state.active.includes('link')} disabled={disabled} onClick={onLink} />
    <ToolButton icon={Table} label="Sisipkan tabel" disabled={disabled || inTable} onClick={() => { editor.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run() }} />
    <ToolButton icon={ImagePlus} label="Sisipkan gambar" disabled={disabled} onClick={onImage} />
    {inTable && <div className="flex w-full flex-wrap gap-1 border-t pt-1" role="group" aria-label="Tabel">
      {TABLE_ACTIONS.map(action => <Button key={action.label} type="button" variant="outline" size="sm" className="h-7" disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => action.run(editor)}>{action.label}</Button>)}
    </div>}
  </div>
}

/** "contoh.com" typed without a scheme means a website. */
const completed = (text: string) => /^[a-z\d-]+(\.[a-z\d-]+)+([/?#]|$)/i.test(text) ? `https://${text}` : text

function LinkDialog({ href, onSave, onClose }: { href: string; onSave: (href: string | null) => void; onClose: () => void }) {
  const [text, setText] = useState(href)
  const [error, setError] = useState('')
  function save(event: FormEvent) {
    event.preventDefault()
    // The dialog sits inside the entry's form: its submit must not save the entry.
    event.stopPropagation()
    const url = completed(text.trim())
    if (!url) onSave(null)
    else if (safeUrl(url)) onSave(url)
    else setError('Tautan harus diawali https://, http://, mailto:, tel:, atau “/” untuk halaman di situs ini.')
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent>
    <form onSubmit={save} noValidate className="grid gap-4">
      <DialogHeader><DialogTitle>Tautan</DialogTitle><DialogDescription>Kosongkan untuk menghapus tautan.</DialogDescription></DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="link-url">Alamat tautan</Label>
        <Input id="link-url" value={text} placeholder="https://" maxLength={2000} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={!!error} aria-describedby={error ? 'link-url-error' : undefined} onChange={event => { setText(event.target.value); setError('') }} />
        {error && <p id="link-url-error" role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Batal</Button><Button type="submit">Pakai</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>
}
