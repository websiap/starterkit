/** @jsxImportSource react */
// Client-only TipTap rich-text editor and pure-React renderer for validated TipTap JSON (`RichDoc`).
// Never imported by server/Worker code.
import { Fragment, type ReactNode } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import { Bold, Code, Heading2, Italic, List, ListOrdered, Quote } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import type { RichDoc, RichMark, RichNode } from '../richtext'

const EDITOR_SURFACE = [
  'min-h-24 rounded-md border bg-background px-3 py-2 text-sm leading-relaxed outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
  '[&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5',
  '[&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-medium',
  '[&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground',
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-2',
  '[&_.is-editor-empty:first-child]:before:pointer-events-none [&_.is-editor-empty:first-child]:before:float-left [&_.is-editor-empty:first-child]:before:h-0',
  '[&_.is-editor-empty:first-child]:before:text-muted-foreground [&_.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]',
].join(' ')

export function RichEditor({
  value,
  onChange,
  placeholder = 'Tulis instruksi atau catatan...',
  className,
}: {
  value: RichDoc
  onChange: (doc: RichDoc) => void
  placeholder?: string
  className?: string
}) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Placeholder.configure({ placeholder }),
    ],
    content: value.content.length ? value : { type: 'doc', content: [{ type: 'paragraph' }] },
    editorProps: {
      attributes: { class: cn(EDITOR_SURFACE, className) },
    },
    onUpdate({ editor: current }) {
      const json = current.getJSON() as RichDoc
      onChange({ type: 'doc', content: Array.isArray(json.content) ? json.content : [] })
    },
  })

  if (!editor) {
    return <div className="min-h-24 rounded-md border bg-muted/30" />
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1 rounded-md border bg-muted/40 p-1">
        <Button
          type="button"
          variant={editor.isActive('bold') ? 'secondary' : 'ghost'}
          size="icon"
          className="size-7"
          aria-label="Tebal"
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant={editor.isActive('italic') ? 'secondary' : 'ghost'}
          size="icon"
          className="size-7"
          aria-label="Miring"
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant={editor.isActive('heading', { level: 2 }) ? 'secondary' : 'ghost'}
          size="icon"
          className="size-7"
          aria-label="Judul bagian"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant={editor.isActive('bulletList') ? 'secondary' : 'ghost'}
          size="icon"
          className="size-7"
          aria-label="Daftar poin"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          <List className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant={editor.isActive('orderedList') ? 'secondary' : 'ghost'}
          size="icon"
          className="size-7"
          aria-label="Daftar bernomor"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant={editor.isActive('blockquote') ? 'secondary' : 'ghost'}
          size="icon"
          className="size-7"
          aria-label="Kutipan"
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        >
          <Quote className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant={editor.isActive('code') ? 'secondary' : 'ghost'}
          size="icon"
          className="size-7"
          aria-label="Kode"
          onClick={() => editor.chain().focus().toggleCode().run()}
        >
          <Code className="size-3.5" />
        </Button>
      </div>
      <EditorContent editor={editor} />
    </div>
  )
}

function applyMarks(text: string, marks: RichMark[] | undefined, key: string): ReactNode {
  let node: ReactNode = text
  if (!marks) return node
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i]!
    const k = `${key}-m${i}`
    switch (mark.type) {
      case 'bold':
        node = <strong key={k}>{node}</strong>
        break
      case 'italic':
        node = <em key={k}>{node}</em>
        break
      case 'strike':
        node = <s key={k}>{node}</s>
        break
      case 'underline':
        node = <u key={k}>{node}</u>
        break
      case 'code':
        node = <code key={k} className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{node}</code>
        break
      case 'link':
        node = (
          <a key={k} href={mark.attrs.href} target="_blank" rel="noopener noreferrer" className="text-primary underline">
            {node}
          </a>
        )
        break
    }
  }
  return node
}

function renderNode(node: RichNode, key: string): ReactNode {
  if (node.type === 'text') return <Fragment key={key}>{applyMarks(node.text ?? '', node.marks, key)}</Fragment>
  if (node.type === 'hardBreak') return <br key={key} />
  if (node.type === 'horizontalRule') return <hr key={key} className="my-3 border-border" />
  const children = (node.content ?? []).map((child, idx) => renderNode(child, `${key}-${idx}`))
  switch (node.type) {
    case 'paragraph':
      return <p key={key} className="my-1.5 leading-relaxed">{children.length ? children : <br />}</p>
    case 'heading': {
      const level = Number(node.attrs?.level ?? 2)
      if (level === 1) return <h3 key={key} className="mt-3 mb-1 text-lg font-semibold">{children}</h3>
      if (level === 3) return <h5 key={key} className="mt-2 mb-1 text-sm font-semibold">{children}</h5>
      return <h4 key={key} className="mt-2.5 mb-1 text-base font-semibold">{children}</h4>
    }
    case 'bulletList':
      return <ul key={key} className="my-1.5 list-disc space-y-1 pl-5">{children}</ul>
    case 'orderedList':
      return <ol key={key} start={Number(node.attrs?.start ?? 1)} className="my-1.5 list-decimal space-y-1 pl-5">{children}</ol>
    case 'listItem':
      return <li key={key}>{children}</li>
    case 'blockquote':
      return <blockquote key={key} className="my-2 border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>
    case 'codeBlock':
      return <pre key={key} className="my-2 overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs"><code>{children}</code></pre>
    default:
      return <div key={key}>{children}</div>
  }
}

export function RichView({ doc, className }: { doc: RichDoc | null | undefined; className?: string }) {
  if (!doc || !doc.content.length) return null
  return <div className={cn('text-sm text-foreground', className)}>{doc.content.map((n, i) => renderNode(n, `n-${i}`))}</div>
}
