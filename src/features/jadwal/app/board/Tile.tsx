/** @jsxImportSource react */
// A lesson on the board, and a place where the chosen lesson can go. Clicks, keys, and hovering are handled by the
// board around them (it reads `data-b` and `data-s`), so a board of a thousand cards stays light.
import { memo } from 'react'
import { ArrowLeftRight, Lock, Pin, TriangleAlert } from 'lucide-react'
import { cn } from '@/ui/utils'
import type { Place } from '../../board'

/** Where it stands in its row or calendar, as CSS lengths. */
export type Box = { x: string; y: string; w: string; h: string }
export type TileProps = Partial<Box> & {
  b: number; hue: number; text: string; problem: string
  /** The name, and what replaces it where the name does not fit. */
  top: string; small?: string; under: string; more?: string
  picked: boolean; locked: boolean; fixed: boolean; missing: boolean; faded?: boolean
}

export const Tile = memo(function Tile({ b, hue, text, problem, top, small, under, more, picked, locked, fixed, missing, faded, x, y, w, h }: TileProps) {
  const Mark = fixed ? Pin : locked ? Lock : null
  return <button type="button" data-b={b} tabIndex={-1} aria-pressed={picked} aria-label={problem ? `${text}. Bentrok: ${problem}` : text} title={problem ? `${text}\n${problem}` : text}
    style={{ '--hue': hue, left: x, top: y, width: w, height: h } as React.CSSProperties}
    className={cn('flex min-w-0 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-md border px-0.5 text-center text-[10px] leading-[1.2] select-none outline-offset-1',
      'border-[hsl(var(--hue)_40%_74%)] bg-[hsl(var(--hue)_62%_90%)] text-[hsl(var(--hue)_55%_20%)] dark:border-[hsl(var(--hue)_30%_38%)] dark:bg-[hsl(var(--hue)_35%_22%)] dark:text-[hsl(var(--hue)_60%_88%)]',
      x === undefined ? 'relative' : 'absolute', missing && 'border-[1.5px] border-dashed border-warning dark:border-warning', problem && 'shadow-[inset_0_0_0_2px_var(--destructive)]', faded && !picked && 'opacity-70', // Under the places: one that only shifts it by a period lies on the card itself.
      picked ? 'z-[3] outline-3 outline-primary' : 'focus-visible:z-[6] focus-visible:outline-2 focus-visible:outline-ring')}>
    <b className="block w-full truncate text-[11px] font-semibold">{small ? <><span className="md:hidden">{small}</span><span className="max-md:hidden">{top}</span></> : top}</b>
    {more && <span className="block w-full truncate tabular-nums opacity-90">{more}</span>}
    {under && <span className="block w-full truncate opacity-85">{under}</span>}
    {Mark && <Mark aria-hidden className="absolute top-px right-px size-2.5" />}
    {missing && <TriangleAlert aria-hidden className="absolute top-px left-px size-2.5 text-warning" />}
  </button>
})

const KIND = {
  free: 'border-2 border-success bg-success/25 text-success', swap: 'border-2 border-warning bg-warning/30 text-warning',
  no: 'border border-destructive/20 bg-[repeating-linear-gradient(135deg,color-mix(in_srgb,var(--destructive)_10%,transparent)_0_3px,transparent_3px_9px)]',
}
export const Swatch = ({ kind }: { kind: Place['kind'] }) => <i aria-hidden className={cn('inline-block size-4 shrink-0 rounded', KIND[kind])} />
export const Target = memo(function Target({ s, kind, text, x, y, w, h }: Box & { s: number; kind: Place['kind']; text: string }) {
  return <button type="button" data-s={s} data-kind={kind} tabIndex={-1} aria-label={text} title={text} style={{ left: x, top: y, width: w, height: h }}
    className={cn('absolute z-[4] flex cursor-pointer items-center justify-center rounded-md focus-visible:z-[6] focus-visible:outline-3 focus-visible:outline-foreground data-over:z-[6] data-over:outline-3 data-over:outline-foreground', KIND[kind])}>
    {kind === 'swap' && <ArrowLeftRight aria-hidden className="size-3.5" />}</button>
})
