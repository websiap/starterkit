/** @jsxImportSource react */
// The article editor (TipTap) and a renderer of the same document. Copied from alurkerja's RichText.tsx, with the formats of
// SPEC section 15 and a link button. Loaded only by the article page; never imported by Worker code.
import { Fragment, useState, type FormEvent, type ReactNode } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import { Bold, Code, Heading2, Heading3, Heading4, Italic, Link as LinkIcon, List, ListOrdered, Minus, Pilcrow, Quote, Redo2, SquareCode, Strikethrough, Undo2, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { safeHref, type RichDoc, type RichMark, type RichNode } from '@/features/siteposts/richtext'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { cn } from '@/ui/utils'

/** How an article reads, in the editor and once it is locked. */
const PROSE = [
  'text-base leading-relaxed break-words [&_p]:my-3 [&_h2]:mt-6 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-semibold',
  '[&_h4]:mt-4 [&_h4]:mb-1 [&_h4]:font-semibold [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_li_p]:my-1',
  '[&_blockquote]:my-4 [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_a]:text-primary [&_a]:underline',
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:text-sm [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_pre]:text-sm [&_pre_code]:p-0 [&_hr]:my-6',
].join(' ')
const SURFACE = [
  'min-h-80 px-4 py-1 outline-none sm:px-6',
  '[&_.is-editor-empty:first-child]:before:pointer-events-none [&_.is-editor-empty:first-child]:before:float-left [&_.is-editor-empty:first-child]:before:h-0',
  '[&_.is-editor-empty:first-child]:before:text-muted-foreground [&_.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]',
].join(' ')

type Tool = { icon: LucideIcon; label: string; active?: (editor: Editor) => boolean; run: (editor: Editor) => void; disabled?: (editor: Editor) => boolean }
const heading = (level: 2 | 3 | 4, icon: LucideIcon): Tool => ({
  icon, label: `Judul bagian ${level}`, active: editor => editor.isActive('heading', { level }), run: editor => { editor.chain().focus().toggleHeading({ level }).run() },
})
const TOOLS: Tool[][] = [
  [
    { icon: Pilcrow, label: 'Paragraf', active: editor => editor.isActive('paragraph'), run: editor => { editor.chain().focus().setParagraph().run() } },
    heading(2, Heading2), heading(3, Heading3), heading(4, Heading4),
  ],
  [
    { icon: Bold, label: 'Tebal', active: editor => editor.isActive('bold'), run: editor => { editor.chain().focus().toggleBold().run() } },
    { icon: Italic, label: 'Miring', active: editor => editor.isActive('italic'), run: editor => { editor.chain().focus().toggleItalic().run() } },
    { icon: Strikethrough, label: 'Coret', active: editor => editor.isActive('strike'), run: editor => { editor.chain().focus().toggleStrike().run() } },
    { icon: Code, label: 'Kode', active: editor => editor.isActive('code'), run: editor => { editor.chain().focus().toggleCode().run() } },
  ],
  [
    { icon: List, label: 'Daftar poin', active: editor => editor.isActive('bulletList'), run: editor => { editor.chain().focus().toggleBulletList().run() } },
    { icon: ListOrdered, label: 'Daftar bernomor', active: editor => editor.isActive('orderedList'), run: editor => { editor.chain().focus().toggleOrderedList().run() } },
    { icon: Quote, label: 'Kutipan', active: editor => editor.isActive('blockquote'), run: editor => { editor.chain().focus().toggleBlockquote().run() } },
    { icon: SquareCode, label: 'Blok kode', active: editor => editor.isActive('codeBlock'), run: editor => { editor.chain().focus().toggleCodeBlock().run() } },
    { icon: Minus, label: 'Garis', run: editor => { editor.chain().focus().setHorizontalRule().run() } },
  ],
  [
    { icon: Undo2, label: 'Urungkan', disabled: editor => !editor.can().undo(), run: editor => { editor.chain().focus().undo().run() } },
    { icon: Redo2, label: 'Ulangi', disabled: editor => !editor.can().redo(), run: editor => { editor.chain().focus().redo().run() } },
  ],
]

function ToolButton({ icon: Icon, label, active = false, disabled = false, onClick }: { icon: LucideIcon; label: string; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return <Button type="button" variant={active ? 'secondary' : 'ghost'} size="icon" className="size-8 shrink-0" aria-label={label} title={label} aria-pressed={active} disabled={disabled}
    onMouseDown={(event) => event.preventDefault()} onClick={onClick}><Icon /></Button>
}

function Toolbar({ editor, onLink }: { editor: Editor; onLink: () => void }) {
  // Only the buttons draw again as the cursor moves, and only when one of them changes.
  const state = useEditorState({ editor, selector: ({ editor }) => TOOLS.flat().map(tool => (tool.active?.(editor) ? 'a' : '') + (tool.disabled?.(editor) ? 'd' : '')).concat(editor.isActive('link') ? 'a' : '').join() }).split(',')
  let index = 0
  return <div role="toolbar" aria-label="Format teks" className="sticky top-14 z-[5] flex gap-0.5 overflow-x-auto rounded-t-xl border-b bg-card p-1">
    {TOOLS.map((group, i) => <Fragment key={i}>
      {i > 0 && <span className="mx-1 my-1.5 w-px shrink-0 bg-border" />}
      {group.map(tool => { const now = state[index++]; return <ToolButton key={tool.label} icon={tool.icon} label={tool.label} active={now.includes('a')} disabled={now.includes('d')} onClick={() => tool.run(editor)} /> })}
      {i === 1 && <ToolButton icon={LinkIcon} label="Tautan" active={state.at(-1) === 'a'} onClick={onLink} />}
    </Fragment>)}
  </div>
}

function LinkDialog({ href, onSave, onClose }: { href: string; onSave: (href: string | null) => void; onClose: () => void }) {
  const [text, setText] = useState(href)
  const [error, setError] = useState('')
  function save(event: FormEvent) {
    event.preventDefault()
    event.stopPropagation()
    if (!text.trim()) return onSave(null)
    const safe = safeHref(text)
    if (safe) onSave(safe)
    else setError('Tautan harus diawali https://, http://, atau mailto:.')
  }
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}><DialogContent><form onSubmit={save} className="grid gap-4">
    <DialogHeader><DialogTitle>Tautan</DialogTitle><DialogDescription>Kosongkan untuk menghapus tautan.</DialogDescription></DialogHeader>
    <div className="grid gap-2">
      <Label htmlFor="link-url">Alamat</Label>
      <Input id="link-url" value={text} placeholder="https://" maxLength={2000} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(event) => { setText(event.target.value); setError('') }} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
    <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Batal</Button><Button type="submit">Pakai</Button></DialogFooter>
  </form></DialogContent></Dialog>
}

/** The editor starts from `value` and keeps its own text from then on: give it a new `key` to load another one. */
export function RichEditor({ value, onChange, children }: { value: RichDoc; onChange: (doc: RichDoc) => void; children?: ReactNode }) {
  const [link, setLink] = useState<string | null>(null)
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] }, underline: false, trailingNode: false,
        link: { openOnClick: false, defaultProtocol: 'https', isAllowedUri: url => safeHref(url) !== null, HTMLAttributes: { target: null, rel: null, class: null } },
      }),
      Placeholder.configure({ placeholder: 'Tulis di sini…' }),
    ],
    content: value.content.length ? value : { type: 'doc', content: [{ type: 'paragraph' }] },
    editorProps: {
      attributes: { class: cn(PROSE, SURFACE), role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Isi tulisan' },
      // Headings from elsewhere keep their place: the post's title is its only heading 1.
      transformPastedHTML: html => html.replace(/<(\/?)h1\b/gi, '<$1h2').replace(/<(\/?)h[56]\b/gi, '<$1h4'),
    },
    onUpdate: ({ editor }) => onChange(editor.getJSON() as RichDoc),
  })
  if (!editor) return <div className="min-h-80 rounded-xl border bg-card" />

  function askLink() {
    if (editor.state.selection.empty && !editor.isActive('link')) return void toast.error('Pilih teks yang mau ditautkan dulu.')
    setLink(String(editor.getAttributes('link').href ?? ''))
  }
  function saveLink(href: string | null) {
    const chain = editor.chain().focus().extendMarkRange('link')
    if (href) chain.setLink({ href }).run()
    else chain.unsetLink().run()
    setLink(null)
  }
  return <div className="rounded-xl border bg-card focus-within:border-ring">
    <Toolbar editor={editor} onLink={askLink} />
    <EditorContent editor={editor} />
    {children}
    {link !== null && <LinkDialog href={link} onSave={saveLink} onClose={() => setLink(null)} />}
  </div>
}

const MARKS = { bold: 'strong', italic: 'em', strike: 's', code: 'code' } as const
const marked = (text: string, marks: RichMark[] = []) => marks.reduceRight<ReactNode>((node, mark) => {
  if (mark.type === 'link') return <a href={mark.attrs.href} target="_blank" rel="noopener noreferrer">{node}</a>
  const Tag = MARKS[mark.type]
  return <Tag>{node}</Tag>
}, text)

function View({ node }: { node: RichNode }): ReactNode {
  const inside = (node.content ?? []).map((child, i) => <View key={i} node={child} />)
  switch (node.type) {
    case 'text': return marked(node.text ?? '', node.marks)
    case 'hardBreak': return <br />
    case 'horizontalRule': return <hr />
    case 'paragraph': return inside.length ? <p>{inside}</p> : null
    case 'heading': { const Tag = `h${node.attrs?.level ?? 2}` as 'h2' | 'h3' | 'h4'; return <Tag>{inside}</Tag> }
    case 'bulletList': return <ul>{inside}</ul>
    case 'orderedList': return <ol start={node.attrs?.start}>{inside}</ol>
    case 'listItem': return <li>{inside}</li>
    case 'blockquote': return <blockquote>{inside}</blockquote>
    case 'codeBlock': return <pre><code>{inside}</code></pre>
    default: return null
  }
}

/** A stored document, to read. */
export const RichView = ({ doc, className }: { doc: RichDoc; className?: string }) => <div className={cn(PROSE, className)}>{doc.content.map((node, i) => <View key={i} node={node} />)}</div>
