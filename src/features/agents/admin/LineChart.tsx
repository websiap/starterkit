/** @jsxImportSource react */
import { useState, type MouseEvent } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { formatChartAxisTick, formatChartTime } from './format'

export type ChartSeries = {
  key: string
  label: string
  color: string
  values: Array<{ bucket: number; value: number }>
}

function buildSegments(
  points: Array<{ bucket: number; value: number }>,
  stepSeconds: number,
  xPctOf: (bucket: number) => number,
  yPctOf: (value: number) => number,
): { paths: string[]; singles: Array<{ x: number; y: number }> } {
  if (points.length === 0) return { paths: [], singles: [] }
  const paths: string[] = []
  const singles: Array<{ x: number; y: number }> = []
  let segment: Array<{ x: number; y: number }> = []

  const flush = () => {
    if (segment.length === 1) {
      singles.push(segment[0]!)
    } else if (segment.length > 1) {
      paths.push(segment.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' '))
    }
    segment = []
  }

  for (let i = 0; i < points.length; i++) {
    const pt = points[i]!
    const prev = i > 0 ? points[i - 1]! : null
    // Break the line whenever a bucket is missing so gaps stay gaps.
    if (prev && pt.bucket - prev.bucket > stepSeconds) {
      flush()
    }
    segment.push({ x: xPctOf(pt.bucket), y: yPctOf(pt.value) })
  }
  flush()
  return { paths, singles }
}

export function LineChart({
  title,
  series,
  stepSeconds,
  fromBucket,
  toBucket,
  maxY,
  dateTicks,
  formatValue,
}: {
  title: string
  series: ChartSeries[]
  stepSeconds: number
  /** Full X-axis start (epoch seconds), e.g. now - range. */
  fromBucket: number
  /** Full X-axis end (epoch seconds), e.g. current bucket. */
  toBucket: number
  /** Fixed Y ceiling (e.g. 100 for percentages); omit to auto-scale. */
  maxY?: number
  /** When true, X-axis ticks show short dates (for 7d / 30d ranges). */
  dateTicks: boolean
  formatValue: (value: number) => string
}) {
  const [hoverBucket, setHoverBucket] = useState<number | null>(null)

  const buckets = [...new Set(series.flatMap(s => s.values.map(p => p.bucket)))].sort((a, b) => a - b)

  if (buckets.length === 0) {
    return <Card className="gap-2 py-3.5">
      <CardHeader className="px-4 pb-0">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
      </CardHeader>
      <CardContent className="px-4">
        <div className="flex h-36 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
          Belum ada data.
        </div>
      </CardContent>
    </Card>
  }

  const domainStart = Math.min(fromBucket, buckets[0]!)
  const domainEnd = Math.max(toBucket, buckets[buckets.length - 1]!, domainStart + stepSeconds)
  const spanBucket = Math.max(stepSeconds, domainEnd - domainStart)

  const rawMaxVal = Math.max(0, ...series.flatMap(s => s.values.map(p => p.value)))
  const yCeiling = maxY ?? (rawMaxVal > 0 ? rawMaxVal * 1.15 : 1)

  const xPctOf = (bucket: number) => Math.min(100, Math.max(0, ((bucket - domainStart) / spanBucket) * 100))
  const yPctOf = (value: number) => 100 - (Math.min(yCeiling, Math.max(0, value)) / yCeiling) * 100

  // 4 evenly spaced ticks across [domainStart, domainEnd] fit cleanly at 360 px without wrapping.
  const xTicks = [0, 1, 2, 3].map(i => Math.round(domainStart + (spanBucket * i) / 3))
  const yLabels = [yCeiling, yCeiling / 2, 0].map(v => formatValue(v))

  const valueBySeries = new Map<string, Map<number, number>>()
  for (const s of series) {
    const m = new Map<number, number>()
    for (const pt of s.values) m.set(pt.bucket, pt.value)
    valueBySeries.set(s.key, m)
  }

  function handleMove(event: MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    const targetBucket = domainStart + ratio * spanBucket
    let nearest = buckets[0]!
    let bestDist = Math.abs(nearest - targetBucket)
    for (let i = 1; i < buckets.length; i++) {
      const dist = Math.abs(buckets[i]! - targetBucket)
      if (dist < bestDist) {
        nearest = buckets[i]!
        bestDist = dist
      }
    }
    setHoverBucket(nearest)
  }

  return <Card className="gap-2 py-3.5">
    <CardHeader className="px-4 pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        {series.length > 1 && <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {series.map(s => <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} />
            {s.label}
          </span>)}
        </div>}
      </div>
    </CardHeader>
    <CardContent className="space-y-1.5 px-4">
      <div className="flex gap-2">
        {/* Crisp HTML Y-axis labels so text stays readable at 360 px and desktop alike. */}
        <div className="flex h-36 shrink-0 flex-col justify-between text-right text-[11px] leading-none text-muted-foreground tabular-nums">
          {yLabels.map((label, i) => <span key={i}>{label}</span>)}
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          {/* Plot area: SVG carries only stretchable lines/paths; dots and labels are HTML. */}
          <div
            className="relative h-36 w-full cursor-crosshair"
            role="img"
            aria-label={`Grafik ${title}`}
            onMouseMove={handleMove}
            onMouseLeave={() => setHoverBucket(null)}
          >
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="absolute inset-0 size-full overflow-visible"
              aria-hidden="true"
            >
              {[0, 50, 100].map(y => (
                <line
                  key={y}
                  x1={0}
                  x2={100}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={y === 100 ? 0.18 : 0.1}
                  strokeWidth={1}
                  strokeDasharray={y === 100 ? undefined : '3 3'}
                  vectorEffect="non-scaling-stroke"
                />
              ))}

              {series.map(s => {
                const { paths } = buildSegments(s.values, stepSeconds, xPctOf, yPctOf)
                return <g key={s.key}>
                  {paths.map((d, i) => (
                    <path
                      key={i}
                      d={d}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </g>
              })}
            </svg>

            {/* Isolated single points as circular HTML dots so they never distort into ovals. */}
            {series.map(s => {
              const { singles } = buildSegments(s.values, stepSeconds, xPctOf, yPctOf)
              return singles.map((pt, i) => (
                <span
                  key={`${s.key}-${i}`}
                  className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{ left: `${pt.x}%`, top: `${pt.y}%`, backgroundColor: s.color }}
                />
              ))
            })}

            {hoverBucket !== null && (
              <>
                <span
                  className="pointer-events-none absolute inset-y-0 -translate-x-1/2 border-l border-dashed border-foreground/30"
                  style={{ left: `${xPctOf(hoverBucket)}%` }}
                />
                {series.map(s => {
                  const val = valueBySeries.get(s.key)?.get(hoverBucket)
                  if (val === undefined) return null
                  return (
                    <span
                      key={`hover-${s.key}`}
                      className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background"
                      style={{ left: `${xPctOf(hoverBucket)}%`, top: `${yPctOf(val)}%`, backgroundColor: s.color }}
                    />
                  )
                })}
              </>
            )}
          </div>

          {/* Crisp HTML X-axis ticks spanning the full [fromBucket, toBucket] range. */}
          <div className="flex items-center justify-between gap-1 text-[11px] leading-none text-muted-foreground tabular-nums">
            {xTicks.map((tick, i) => (
              <span key={i} className="whitespace-nowrap">
                {formatChartAxisTick(tick, dateTicks)}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="flex min-h-4 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
        {hoverBucket !== null ? (
          <>
            <span className="font-medium text-foreground">{formatChartTime(hoverBucket, true)}</span>
            {series.map(s => {
              const val = valueBySeries.get(s.key)?.get(hoverBucket)
              return <span key={s.key}>
                {s.label}: <span className="font-medium text-foreground">{val !== undefined ? formatValue(val) : '-'}</span>
              </span>
            })}
          </>
        ) : (
          <span>Arahkan kursor ke grafik untuk melihat nilai.</span>
        )}
      </div>
    </CardContent>
  </Card>
}
