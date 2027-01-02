/** @jsxImportSource react */
// A list of rows (a repeated field or a gallery): add, order by button or drag, duplicate, and delete with "Urungkan"
// until the page is saved (SPEC §7.4). Dragging is an extra for a mouse; the buttons do the same by keyboard and touch.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Copy, GripVertical, Plus, Trash2 } from 'lucide-react'
import { LIMITS } from '@/features/cms/content-types/contract'
import { Button } from '@/ui/components/button'

type Props<T> = {
  items: T[]
  onChange: (items: T[]) => void
  /** What one row is called: “varian”, “gambar”. */
  noun: string
  render: (item: T, index: number, set: (item: T) => void) => ReactNode
  /** Draws the button that adds rows. It calls `add` with the new ones. */
  adder: (add: (rows: T[]) => void, props: { disabled: boolean; 'data-rows': string; 'data-act': 'add' }) => ReactNode
  /** Leaves the row with its buttons beside it, for a short one such as a picture. */
  compact?: boolean
  copy?: boolean
  /** Whether a row holds something worth offering back. */
  kept: (item: T) => boolean
  /** What a deleted row held, for its placeholder. */
  named?: (item: T) => string
  disabled: boolean
  max?: number
  /** What “Duplikat” puts in the new row, when a plain copy will not do. */
  clone?: (item: T) => T
}

const capitalized = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

export function Rows<T>({ items, onChange, noun, render, adder, compact, copy = true, kept, named, disabled, max = LIMITS.rows, clone = item => structuredClone(item) }: Props<T>) {
  const list = useId()
  // A key per row, moved with it: a control that reads its value once keeps the right one.
  const next = useRef(items.length)
  const [keys, setKeys] = useState(() => items.map((_, index) => index))
  const [removed, setRemoved] = useState<{ item: T; index: number; key: number }[]>([])
  const [said, setSaid] = useState('')
  const [dragged, setDragged] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  /** Selectors to try, in order, once the change is drawn. */
  const focus = useRef<string[]>([])
  useEffect(() => {
    for (const selector of focus.current) {
      const target = box.current?.querySelector<HTMLElement>(selector)
      if (target) { target.focus(); break }
    }
    focus.current = []
  })

  const Noun = capitalized(noun)
  const button = (key: number, act: string) => `[data-rows="${list}"][data-key="${key}"][data-act="${act}"]:not(:disabled)`
  const addButton = `[data-rows="${list}"][data-act="add"]`
  const change = (rows: T[], ids: number[]) => { setKeys(ids); onChange(rows) }
  const move = (from: number, to: number) => {
    const rows = [...items], ids = [...keys]
    rows.splice(to, 0, ...rows.splice(from, 1))
    ids.splice(to, 0, ...ids.splice(from, 1))
    setSaid(`${Noun} dipindah ke urutan ${to + 1}.`)
    change(rows, ids)
    return ids[to]!
  }
  const insert = (index: number, rows: T[], ids: number[]) => change(
    [...items.slice(0, index), ...rows, ...items.slice(index)], [...keys.slice(0, index), ...ids, ...keys.slice(index)])
  const add = (rows: T[]) => {
    const more = rows.slice(0, max - items.length)
    if (!more.length) return
    const ids = more.map(() => next.current++)
    const added = `li[data-rows="${list}"][data-key="${ids.at(-1)}"]`
    focus.current = [`${added} [data-body] :is(input, textarea, select, button, [contenteditable])`, `${added} [data-act]:not(:disabled)`]
    setSaid(`${Noun} ditambahkan.`)
    insert(items.length, more, ids)
  }
  const duplicate = (index: number) => {
    const id = next.current++
    focus.current = [button(id, 'copy'), button(id, 'remove')]
    setSaid(`${Noun} ${index + 1} diduplikat.`)
    insert(index + 1, [clone(items[index]!)], [id])
  }
  const remove = (index: number) => {
    const item = items[index]!, key = keys[index]!
    const offer = kept(item)
    if (offer) setRemoved([...removed, { item, index, key }])
    focus.current = offer ? [`[data-undo="${key}"]`] : [addButton]
    setSaid(`${Noun} dihapus.${offer ? ' Tombol Urungkan ada di tempatnya.' : ''}`)
    change(items.filter((_, at) => at !== index), keys.filter((_, at) => at !== index))
  }
  const undo = (position: number) => {
    const back = removed[position]!
    const index = Math.min(back.index, items.length)
    setRemoved(removed.filter((_, at) => at !== position))
    focus.current = [button(back.key, 'remove'), button(back.key, 'up')]
    setSaid(`${Noun} dikembalikan.`)
    insert(index, [back.item], [back.key])
  }

  const holes = (at: number) => removed.map((row, position) => Math.min(row.index, items.length) !== at ? null
    : <li key={`gone-${row.key}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3 text-sm text-muted-foreground">
      <span className="min-w-0 break-words">{Noun} dihapus{named?.(row.item) ? `: “${named(row.item)}”` : ''}.</span>
      <Button type="button" variant="outline" size="sm" disabled={disabled || items.length >= max} data-undo={row.key} onClick={() => undo(position)}>Urungkan</Button>
    </li>)

  return <div ref={box} className="space-y-3">
    <ol className="space-y-3">
      {items.flatMap((item, index) => {
        const key = keys[index] ?? -1 - index
        const label = `${noun} ${index + 1}`
        const act = (name: string) => ({ 'data-rows': list, 'data-key': key, 'data-act': name })
        const tools = <div className="flex flex-wrap items-center justify-end gap-1">
          <Button type="button" variant="ghost" size="sm" {...act('up')} disabled={disabled || !index} aria-label={`Naikkan ${label}`}
            onClick={() => { const id = move(index, index - 1); focus.current = [button(id, 'up'), button(id, 'down')] }}><ArrowUp />Naik</Button>
          <Button type="button" variant="ghost" size="sm" {...act('down')} disabled={disabled || index === items.length - 1} aria-label={`Turunkan ${label}`}
            onClick={() => { const id = move(index, index + 1); focus.current = [button(id, 'down'), button(id, 'up')] }}><ArrowDown />Turun</Button>
          {copy && <Button type="button" variant="ghost" size="icon" className="size-8" {...act('copy')} disabled={disabled || items.length >= max} aria-label={`Duplikat ${label}`} title="Duplikat" onClick={() => duplicate(index)}><Copy /></Button>}
          <Button type="button" variant="ghost" size="icon" className="size-8 text-destructive" {...act('remove')} disabled={disabled} aria-label={`Hapus ${label}`} title="Hapus" onClick={() => remove(index)}><Trash2 /></Button>
        </div>
        const grip = <span draggable={!disabled} aria-hidden="true" title="Seret untuk memindahkan" className="cursor-grab text-muted-foreground"
          onDragStart={event => { event.dataTransfer.setData('text/plain', label); setDragged(key) }} onDragEnd={() => setDragged(null)}><GripVertical className="size-4" /></span>
        return [...holes(index), <li key={key} data-rows={list} data-key={key} role="group" aria-label={`${Noun} ${index + 1}`} className="rounded-md border p-3"
          onDragOver={event => { if (dragged !== null) { event.preventDefault(); event.stopPropagation() } }}
          onDrop={event => {
            const from = dragged === null ? -1 : keys.indexOf(dragged)
            if (from < 0) return
            event.preventDefault(); event.stopPropagation(); setDragged(null)
            if (from !== index) move(from, index)
          }}>
          {compact ? <div className="flex flex-wrap items-center gap-3">
            {/* On a narrow screen the buttons go below rather than over the body. */}
            {grip}<div data-body className="min-w-40 flex-1">{render(item, index, value => onChange(items.map((row, at) => at === index ? value : row)))}</div><div className="ml-auto">{tools}</div>
          </div> : <div className="space-y-3">
            <div className="flex items-center gap-2">{grip}<span className="text-sm font-medium">{Noun} {index + 1}</span></div>
            <div data-body className="space-y-4">{render(item, index, value => onChange(items.map((row, at) => at === index ? value : row)))}</div>
            {tools}
          </div>}
        </li>]
      })}
      {holes(items.length)}
    </ol>
    {adder(add, { disabled: disabled || items.length >= max, 'data-rows': list, 'data-act': 'add' })}
    {items.length >= max && <p className="text-xs text-muted-foreground">Paling banyak {max} {noun}.</p>}
    <p className="sr-only" role="status">{said}</p>
  </div>
}

/** The button most lists add a row with. */
export const AddButton = ({ label, ...props }: { label: string } & React.ComponentProps<typeof Button>) =>
  <Button type="button" variant="outline" size="sm" {...props}><Plus />{label}</Button>
