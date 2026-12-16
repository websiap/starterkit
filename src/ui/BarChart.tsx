/** @jsxImportSource react */
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

export type BarDatum = {
  /** The bar's name on the axis and in the tooltip ("12 Mei"). */
  label: string
  value: number
  /** More lines for the tooltip ("4 pesanan"). */
  detail?: ReactNode
}

const MIN_SLOTS = 7

/** The smallest "round" number (1, 2, 2.5, 5 × 10ⁿ) at or above `value`: the top of the axis. */
export function niceMax(value: number): number {
  if (!(value > 0)) return 1
  const power = 10 ** Math.floor(Math.log10(value))
  for (const step of [1, 2, 2.5, 5, 10]) if (step * power >= value) return step * power
  return 10 * power
}

/**
 * A bar chart for a series over time or categories: bars in SVG, axis labels in HTML (they keep their size at any
 * width), a tooltip on hover or focus (arrow keys move it), and a hidden table for screen readers. No dependency.
 */
export function BarChart({ data, label, format = (value) => String(value), height = 200, empty = t('Belum ada data.'), className }: {
  data: BarDatum[]
  /** What the chart shows, for screen readers ("Penjualan per hari"). */
  label: string
  /** Formats values on the axis and in the tooltip. */
  format?: (value: number) => string
  /** The plot's height in pixels. */
  height?: number
  /** Shown instead of the chart when every value is 0 or there are no bars. */
  empty?: ReactNode
  className?: string
}) {
  const id = useId()
  const [active, setActive] = useState<number | null>(null)
  const count = data.length
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)))
  if (!count || data.every((d) => d.value === 0)) {
    return <div className={cn('flex items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground', className)} style={{ height }}>{empty}</div>
  }

  const ticks = [max, max / 2, 0]
  const every = Math.max(1, Math.ceil(count / 6))
  const gap = count > 40 ? 0.1 : 0.25
  const current = active === null ? null : data[active]
  // A short series keeps bars narrow and centred: at least MIN_SLOTS bar widths across.
  const slots = Math.max(count, MIN_SLOTS)
  const offset = (slots - count) / 2
  const at = (index: number) => (offset + index + 0.5) / slots

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    const jump = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : null
    if (!step && jump === null) return
    event.preventDefault()
    setActive((index) => jump ?? Math.min(count - 1, Math.max(0, (index ?? (step > 0 ? -1 : count)) + step)))
  }

  return <figure className={cn('m-0 grid grid-cols-[auto_1fr] gap-x-2', className)}>
    <div className="relative text-right text-[11px] tabular-nums text-muted-foreground" style={{ height }} aria-hidden>
      {ticks.map((tick, i) => <span key={i} className="absolute right-0 -translate-y-1/2 whitespace-nowrap" style={{ top: `${(i / (ticks.length - 1)) * 100}%` }}>{format(tick)}</span>)}
      <span className="invisible block whitespace-nowrap">{format(max)}</span>
    </div>

    <div className="relative" style={{ height }}>
      <svg role="img" aria-labelledby={`${id}-title`} aria-describedby={`${id}-table`} tabIndex={0} viewBox={`0 0 ${slots} 100`} preserveAspectRatio="none"
        className="block size-full overflow-visible rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onKeyDown={onKeyDown} onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setActive(Math.min(count - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * slots - offset))))
        }}>
        <title id={`${id}-title`}>{label}</title>
        {ticks.map((_, i) => <line key={i} x1={0} x2={slots} y1={(i / (ticks.length - 1)) * 100} y2={(i / (ticks.length - 1)) * 100}
          className={i === ticks.length - 1 ? 'stroke-border' : 'stroke-border/60'} strokeDasharray={i === ticks.length - 1 ? undefined : '3 3'} vectorEffect="non-scaling-stroke" />)}
        {data.map((d, i) => {
          const h = (Math.max(0, d.value) / max) * 100
          return <rect key={i} x={offset + i + gap / 2} width={1 - gap} y={100 - h} height={h}
            className={cn('fill-primary transition-opacity', active !== null && active !== i && 'opacity-50')} />
        })}
      </svg>

      {current && active !== null && <div role="status" className="pointer-events-none absolute bottom-full z-10 mb-2 rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md"
        style={{ left: `${at(active) * 100}%`, transform: `translateX(${at(active) < 0.2 ? '-10%' : at(active) > 0.8 ? '-90%' : '-50%'})` }}>
        <p className="whitespace-nowrap font-medium">{current.label}</p>
        <p className="whitespace-nowrap tabular-nums">{format(current.value)}</p>
        {current.detail && <div className="whitespace-nowrap text-muted-foreground">{current.detail}</div>}
      </div>}
    </div>

    <div />
    <div className="relative mt-1 h-4 text-[11px] text-muted-foreground" aria-hidden>
      {data.map((d, i) => i % every === 0 && <span key={i} className="absolute whitespace-nowrap"
        style={{ left: `${at(i) * 100}%`, transform: `translateX(${at(i) < 0.1 ? '-25%' : at(i) > 0.9 ? '-75%' : '-50%'})` }}>{d.label}</span>)}
    </div>

    <table id={`${id}-table`} className="sr-only">
      <caption>{label}</caption>
      <tbody>{data.map((d, i) => <tr key={i}><th scope="row">{d.label}</th><td>{format(d.value)}</td></tr>)}</tbody>
    </table>
  </figure>
}
