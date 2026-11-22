/** @jsxImportSource react */
// A constrained rich-text editor for campaign content (DESIGN §6): a toolbar (bold, italic, heading, lists, link,
// video) over a contenteditable surface. It can only produce HTML the sanitizer keeps — pasted content arrives as
// plain text, links and videos go through validated rows, and the server sanitizes again on save — and the story's
// preview is rendered by the server through the same sanitizer, so nothing typed here executes as arbitrary HTML.
// Uploaded images wait for the campaign asset store; the video row inserts the provider's own player address, which
// the sanitizer rebuilds from the id, never embed code from the user.
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { Bold, Heading2, Image as ImageIcon, Italic, Link2, List, ListOrdered, SquarePlay } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'

type Cmd = 'bold' | 'italic' | 'h2' | 'ul' | 'ol' | 'link' | 'image' | 'video'

const TOOLS: { cmd: Cmd; icon: typeof Bold; label: string }[] = [
  { cmd: 'bold', icon: Bold, label: 'Tebal' },
  { cmd: 'italic', icon: Italic, label: 'Miring' },
  { cmd: 'h2', icon: Heading2, label: 'Judul' },
  { cmd: 'ul', icon: List, label: 'Daftar' },
  { cmd: 'ol', icon: ListOrdered, label: 'Daftar bernomor' },
  { cmd: 'link', icon: Link2, label: 'Tautan' },
  { cmd: 'image', icon: ImageIcon, label: 'Gambar' },
  { cmd: 'video', icon: SquarePlay, label: 'Video' },
]

/** The player address a YouTube or Vimeo page URL points at, or null. The sanitizer rebuilds the iframe from it. */
const videoSrc = (raw: string): string | null => {
  const yt = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{11})/.exec(raw)
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`
  const vm = /vimeo\.com\/(\d{1,12})/.exec(raw)
  return vm ? `https://player.vimeo.com/video/${vm[1]}` : null
}

/** Tailwind child selectors that give sanitized rich text the same look in the editor, the preview and the update
 *  cards, without a second stylesheet for the admin app. */
export const RICH_STYLES = '[&_h2]:mt-4 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:text-base [&_h3]:font-semibold [&_h4]:mt-3 [&_h4]:text-sm [&_h4]:font-semibold [&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 [&_img]:mt-2 [&_img]:max-w-full [&_img]:rounded-md [&_iframe]:mt-2 [&_iframe]:aspect-video [&_iframe]:w-full [&_iframe]:rounded-md'

export function RichText({ value, onChange, label, video = false, minRows = 64, onImage }: {
  value: string
  onChange: (html: string) => void
  label: string
  /** The story allows video embeds and uploaded images; update bodies allow neither (the prototype's toolbar). */
  video?: boolean
  minRows?: number
  /** Uploads a chosen image and answers its media path. Absent: the toolbar has no image button. */
  onImage?: (file: File) => Promise<string>
}) {
  const editor = useRef<HTMLDivElement>(null)
  const savedRange = useRef<Range | null>(null)
  const [row, setRow] = useState<'link' | 'video' | null>(null)
  const [rowValue, setRowValue] = useState('')
  const [msg, setMsg] = useState<{ text: string; bad: boolean }>({ text: '', bad: false })
  const labelId = useRef(`rich-label-${Math.random().toString(36).slice(2, 8)}`).current

  // The editor starts from the sanitized HTML the server stored. When the value changes from outside (a save
  // canonicalized it, or Batal restored it) while nobody is typing here, adopt it.
  useEffect(() => {
    const el = editor.current
    if (el && document.activeElement !== el && el.innerHTML !== value) el.innerHTML = value
  }, [value])

  const report = () => { if (editor.current) onChange(editor.current.innerHTML) }

  function remember() {
    const selection = window.getSelection()
    if (selection && selection.rangeCount) savedRange.current = selection.getRangeAt(0).cloneRange()
  }
  function restore() {
    const el = editor.current!
    el.focus()
    if (savedRange.current) {
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(savedRange.current)
    }
  }

  function command(cmd: Cmd) {
    const el = editor.current!
    el.focus()
    if (cmd === 'bold' || cmd === 'italic') document.execCommand(cmd)
    else if (cmd === 'h2') document.execCommand('formatBlock', false, document.queryCommandValue('formatBlock') === 'h2' ? 'p' : 'h2')
    else if (cmd === 'ul') document.execCommand('insertUnorderedList')
    else if (cmd === 'ol') document.execCommand('insertOrderedList')
    else if (cmd === 'image') { remember(); pickImage() }
    else { remember(); setRowValue(''); setMsg({ text: '', bad: false }); setRow(cmd); return }
    report()
  }

  /** The image button opens a file picker; the upload runs while the insertion point is remembered. */
  function pickImage() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/jpeg,image/png,image/webp'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file || !onImage) return
      setMsg({ text: 'Mengunggah gambar…', bad: false })
      try {
        const path = await onImage(file)
        restore()
        document.execCommand('insertHTML', false, `<img src="${path}" alt="">`)
        setMsg({ text: '', bad: false })
        report()
      } catch (error) { setMsg({ text: error instanceof Error ? error.message : 'Gagal mengunggah gambar.', bad: true }) }
    }
    input.click()
  }

  function submitRow(kind: 'link' | 'video') {
    const url = rowValue.trim()
    if (kind === 'link') {
      if (!/^https?:\/\//i.test(url)) { setMsg({ text: 'Tautan harus diawali http:// atau https://.', bad: true }); return }
      restore()
      document.execCommand('createLink', false, url)
    } else {
      const src = videoSrc(url)
      if (!src) { setMsg({ text: 'Hanya video YouTube atau Vimeo.', bad: true }); return }
      restore()
      // The provider's own player address, not embed code: the sanitizer rebuilds the iframe from it on save.
      document.execCommand('insertHTML', false, `<iframe src="${src}" title="Video"></iframe>`)
      setMsg({ text: 'Video disisipkan sebagai pemutar aman dari penyedianya, bukan kode sisipan.', bad: false })
    }
    setRow(null)
    setRowValue('')
    report()
  }

  const rowKeyDown = (kind: 'link' | 'video') => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') { event.preventDefault(); submitRow(kind) }
    if (event.key === 'Escape') setRow(null)
  }

  return <div className="space-y-2">
    <span id={labelId} className="text-sm font-medium">{label}</span>
    <div className="rounded-md border border-input shadow-xs focus-within:ring-[3px] focus-within:ring-ring/50">
      <div className="flex flex-wrap items-center gap-0.5 border-b p-1" role="toolbar" aria-label={label}>
        {TOOLS.filter(tool => (tool.cmd !== 'video' && tool.cmd !== 'image') || (tool.cmd === 'video' && video) || (tool.cmd === 'image' && !!onImage)).map(tool => (
          <Button key={tool.cmd} type="button" variant="ghost" size="icon" className="size-8" aria-label={tool.label}
            title={tool.label} onMouseDown={event => event.preventDefault()} onClick={() => command(tool.cmd)}>
            <tool.icon />
          </Button>
        ))}
      </div>
      <div ref={editor} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true"
        aria-labelledby={labelId} data-rich-editor
        className={`story-body px-3 py-2 text-sm outline-none ${RICH_STYLES}`}
        style={{ minHeight: minRows * 4 }}
        onInput={report} onBlur={report}
        onPaste={(event: ClipboardEvent<HTMLDivElement>) => {
          // Pasted content arrives as plain text; the server sanitizes again on save.
          event.preventDefault()
          document.execCommand('insertText', false, event.clipboardData.getData('text/plain'))
        }} />
    </div>
    {row && <div className="flex items-center gap-2">
      <Input className="h-8" autoFocus value={rowValue} onChange={event => setRowValue(event.target.value)}
        onKeyDown={rowKeyDown(row)}
        placeholder={row === 'link' ? 'https://…' : 'Tautan YouTube atau Vimeo'}
        aria-label={row === 'link' ? 'Alamat tautan' : 'Tautan video'} />
      <Button type="button" variant="outline" size="sm" onClick={() => submitRow(row)}>{row === 'link' ? 'Pasang' : 'Sisipkan'}</Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setRow(null)}>Batal</Button>
    </div>}
    {msg.text && <p className={msg.bad ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{msg.text}</p>}
  </div>
}
