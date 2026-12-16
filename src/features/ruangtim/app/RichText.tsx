/** @jsxImportSource react */
// Rich text: a TipTap editor (descriptions, comments) with @mentions of the room's people, and a renderer that turns
// the stored JSON into React elements (never HTML). The server keeps only the nodes richtext.ts allows.
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import Mention from '@tiptap/extension-mention'
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion'
import { Bold, Italic, List, ListOrdered } from 'lucide-react'
import { cn } from '@/ui/utils'
import type { RichDoc, RichMark, RichNode } from '../richtext'

export type Mentionable = { id: number; fullName: string }

/** A small popup under the caret listing people whose name matches what follows "@". Plain DOM: TipTap drives it. */
function mentionPopup() {
  let element: HTMLDivElement | null = null
  let items: Mentionable[] = []
  let selected = 0
  let command: ((item: { id: string; label: string }) => void) | null = null

  const paint = () => {
    if (!element) return
    element.replaceChildren(...(items.length ? items.map((item, index) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = item.fullName
      button.className = cn('block w-full truncate rounded px-2 py-1.5 text-left text-sm', index === selected ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60')
      button.onmousedown = event => { event.preventDefault(); command?.({ id: String(item.id), label: item.fullName }) }
      return button
    }) : [Object.assign(document.createElement('p'), { textContent: 'Tidak ada yang cocok', className: 'px-2 py-1.5 text-sm text-muted-foreground' })]))
  }
  const place = (props: SuggestionProps<Mentionable>) => {
    const rect = props.clientRect?.()
    if (!element || !rect) return
    element.style.left = `${Math.min(rect.left, window.innerWidth - 230)}px`
    element.style.top = `${rect.bottom + 4}px`
  }
  return {
    onStart(props: SuggestionProps<Mentionable>) {
      element = document.createElement('div')
      element.className = 'fixed z-[100] w-56 rounded-md border bg-popover p-1 text-popover-foreground shadow-md'
      element.setAttribute('role', 'listbox')
      document.body.appendChild(element)
      items = props.items; selected = 0; command = props.command
      paint(); place(props)
    },
    onUpdate(props: SuggestionProps<Mentionable>) {
      items = props.items; selected = 0; command = props.command
      paint(); place(props)
    },
    onKeyDown({ event }: SuggestionKeyDownProps) {
      if (event.key === 'ArrowDown') { selected = (selected + 1) % Math.max(items.length, 1); paint(); return true }
      if (event.key === 'ArrowUp') { selected = (selected - 1 + items.length) % Math.max(items.length, 1); paint(); return true }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const item = items[selected]
        if (item) command?.({ id: String(item.id), label: item.fullName })
        return true
      }
      if (event.key === 'Escape') { element?.remove(); element = null; return true }
      return false
    },
    onExit() { element?.remove(); element = null },
  }
}

// The editor's look, with Tailwind (no stylesheet): lists, spacing, mentions, and the placeholder of an empty editor.
const EDITOR_CLASS = ['min-h-20 rounded-md border bg-background px-3 py-2 text-sm leading-relaxed outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
  '[&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-medium',
  '[&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_a]:text-primary [&_a]:underline [&_code]:rounded [&_code]:bg-muted [&_code]:px-1',
  '[&_.is-editor-empty:first-child]:before:pointer-events-none [&_.is-editor-empty:first-child]:before:float-left [&_.is-editor-empty:first-child]:before:h-0',
  '[&_.is-editor-empty:first-child]:before:text-muted-foreground [&_.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]'].join(' ')

const isEmpty = (editor: Editor) => editor.isEmpty && !editor.getJSON().content?.some(node => node.type === 'horizontalRule')

/**
 * A rich text editor. `onSubmit` (Ctrl/⌘ + Enter) gets the document, or null when it is empty. `resetKey` clears it
 * (after a comment is sent).
 */
export function RichEditor({ initial, people, placeholder, onSubmit, onChange, autoFocus = false, minimal = false, resetKey, className }: {
  initial?: RichDoc | null
  people: Mentionable[]
  placeholder?: string
  onSubmit?: (doc: RichDoc | null) => void
  onChange?: (doc: RichDoc | null) => void
  autoFocus?: boolean
  /** No toolbar (comments). */
  minimal?: boolean
  resetKey?: number
  className?: string
}) {
  const peopleRef = useRef(people)
  peopleRef.current = people
  const submitRef = useRef(onSubmit)
  submitRef.current = onSubmit
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'] } }),
      Placeholder.configure({ placeholder: placeholder ?? '' }),
      Mention.configure({
        HTMLAttributes: { class: 'rounded bg-primary/10 px-1 font-medium text-primary' },
        renderText: ({ node }) => `@${node.attrs.label}`,
        suggestion: {
          items: ({ query }) => peopleRef.current.filter(person => person.fullName.toLowerCase().includes(query.toLowerCase())).slice(0, 8),
          render: mentionPopup,
        },
      }),
    ],
    content: initial ?? undefined,
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: { class: cn(EDITOR_CLASS, className) },
      handleKeyDown: (_, event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && submitRef.current && editor) {
          submitRef.current(isEmpty(editor) ? null : editor.getJSON() as RichDoc)
          return true
        }
        return false
      },
    },
    onUpdate: ({ editor: current }) => onChange?.(isEmpty(current) ? null : current.getJSON() as RichDoc),
    immediatelyRender: true,
  })
  useLayoutEffect(() => { if (resetKey !== undefined) editor?.commands.clearContent() }, [resetKey]) // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="space-y-1">
    {!minimal && editor && <div className="flex gap-0.5" role="toolbar" aria-label="Format teks">
      {([
        ['Tebal', Bold, () => editor.chain().focus().toggleBold().run(), editor.isActive('bold')],
        ['Miring', Italic, () => editor.chain().focus().toggleItalic().run(), editor.isActive('italic')],
        ['Daftar', List, () => editor.chain().focus().toggleBulletList().run(), editor.isActive('bulletList')],
        ['Daftar bernomor', ListOrdered, () => editor.chain().focus().toggleOrderedList().run(), editor.isActive('orderedList')],
      ] as const).map(([label, Icon, run, active]) => <button key={label} type="button" aria-label={label} aria-pressed={active} onClick={run}
        className={cn('rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground', active && 'bg-accent text-foreground')}><Icon className="size-4" /></button>)}
    </div>}
    <EditorContent editor={editor} />
  </div>
}

function marked(text: ReactNode, marks: RichMark[] | undefined, key: number): ReactNode {
  return (marks ?? []).reduce<ReactNode>((inner, mark) => {
    switch (mark.type) {
      case 'bold': return <strong>{inner}</strong>
      case 'italic': return <em>{inner}</em>
      case 'strike': return <s>{inner}</s>
      case 'underline': return <u>{inner}</u>
      case 'code': return <code className="rounded bg-muted px-1 font-mono text-[0.9em]">{inner}</code>
      case 'link': return <a href={mark.attrs.href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2">{inner}</a>
    }
  }, <span key={key}>{text}</span>)
}

function render(node: RichNode, key: number): ReactNode {
  const children = (node.content ?? []).map((child, index) => render(child, index))
  switch (node.type) {
    case 'text': return marked(node.text, node.marks, key)
    case 'hardBreak': return <br key={key} />
    case 'horizontalRule': return <hr key={key} className="my-3" />
    case 'mention': return <span key={key} className="rounded bg-primary/10 px-1 font-medium text-primary">@{node.attrs?.label}</span>
    case 'paragraph': return <p key={key}>{children.length ? children : <br />}</p>
    case 'heading': {
      const level = node.attrs?.level
      return level === 1 ? <h3 key={key} className="text-lg font-semibold">{children}</h3> : level === 2 ? <h4 key={key} className="font-semibold">{children}</h4> : <h5 key={key} className="font-medium">{children}</h5>
    }
    case 'bulletList': return <ul key={key} className="list-disc pl-5">{children}</ul>
    case 'orderedList': return <ol key={key} start={Number(node.attrs?.start ?? 1)} className="list-decimal pl-5">{children}</ol>
    case 'listItem': return <li key={key}>{children}</li>
    case 'blockquote': return <blockquote key={key} className="border-l-2 pl-3 text-muted-foreground">{children}</blockquote>
    case 'codeBlock': return <pre key={key} className="overflow-x-auto rounded bg-muted p-2 font-mono text-xs">{children}</pre>
    default: return null
  }
}

/** A stored document as React elements. */
export function RichView({ doc, className }: { doc: RichDoc | null; className?: string }) {
  if (!doc) return null
  return <div className={cn('space-y-2 text-sm leading-relaxed break-words', className)}>{doc.content.map((node, index) => render(node, index))}</div>
}
