/** @jsxImportSource react */
import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { formatChartTime } from './format'

export type ChartSeries = {
  key: string
  label: string
  color: string
  values: Array<{ bucket: number; value: number }>
}

const WIDTH = 640
const HEIGHT = 190
const PAD = { top: 14, right: 16, bottom: 28, left: 48 }
const PLOT_W = WIDTH - PAD.left - PAD.right
const PLOT_H = HEIGHT - PAD.top - PAD.bottom

function buildSegments(
  points: Array<{ bucket: number; value: number }>,
  stepSeconds: number,
  xOf: (bucket: number) => number,
  yOf: (value: number) => number,
): { paths: string[]; singles: Array<{ x: number; y: number }> } {
  if (points.length === 0) return { paths: [], singles: [] }
  const paths: string[] = []
  const singles: Array<{ x: number; y: number }> = []
  let segment: Array<{ x: number; y: number }> = []

  const flush = () => {
    if (segment.length === 1) {
      singles.push(segment[0]!)
    } else if (segment.length > 1) {
      paths.push(segment.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '))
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
    segment.push({ x: xOf(pt.bucket), y: yOf(pt.value) })
  }
  flush()
  return { paths, singles }
}

export function LineChart({
  title,
  series,
  stepSeconds,
  maxY,
  showDay,
  formatValue,
}: {
  title: string
  series: ChartSeries[]
  stepSeconds: number
  /** Fixed Y ceiling (e.g. 100 for percentages); omit to auto-scale. */
  maxY?: number
  showDay: boolean
  formatValue: (value: number) => string
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const buckets = [...new Set(series.flatMap(s => s.values.map(p => p.bucket)))].sort((a, b) => a - b)
  const hasData = buckets.length > 0

  if (!hasData) {
    return <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex h-44 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
          Belum ada data.
        </div>
      </CardContent>
    </Card>
  }

  const minBucket = buckets[0]!
  const maxBucket = buckets[buckets.length - 1]!
  const spanBucket = Math.max(stepSeconds, maxBucket - minBucket)
  const rawMaxVal = Math.max(0, ...series.flatMap(s => s.values.map(p => p.value)))
  const yCeiling = maxY ?? (rawMaxVal > 0 ? rawMaxVal * 1.15 : 1)

  const xOf = (bucket: number) => PAD.left + ((bucket - minBucket) / spanBucket) * PLOT_W
  const yOf = (value: number) => PAD.top + PLOT_H - (Math.min(yCeiling, Math.max(0, value)) / yCeiling) * PLOT_H

  const yTicks = [0, 0.5, 1].map(f => ({
    y: PAD.top + PLOT_H - f * PLOT_H,
    label: formatValue(f * yCeiling),
  }))

  const xTickBuckets = minBucket === maxBucket
    ? [minBucket]
    : [minBucket, Math.round((minBucket + maxBucket) / 2), maxBucket]

  const hoverBucket = hoverIdx !== null ? buckets[hoverIdx] ?? null : null
  const valueBySeries = new Map<string, Map<number, number>>()
  for (const s of series) {
    const m = new Map<number, number>()
    for (const pt of s.values) m.set(pt.bucket, pt.value)
    valueBySeries.set(s.key, m)
  }

  return <Card>
    <CardHeader className="pb-2">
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
    <CardContent className="space-y-2">
      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-44 w-full select-none overflow-visible"
          role="img"
          aria-label={`Grafik ${title}`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {yTicks.map((tick, i) => <g key={i}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={tick.y}
              y2={tick.y}
              stroke="currentColor"
              strokeOpacity={0.12}
              strokeDasharray={i === 0 ? undefined : '3 3'}
            />
            <text
              x={PAD.left - 8}
              y={tick.y + 3.5}
              textAnchor="end"
              fontSize={10}
              fill="currentColor"
              fillOpacity={0.55}
            >
              {tick.label}
            </text>
          </g>)}

          {xTickBuckets.map((b, i) => <text
            key={i}
            x={xOf(b)}
            y={HEIGHT - 8}
            textAnchor={i === 0 ? 'start' : i === xTickBuckets.length - 1 ? 'end' : 'middle'}
            fontSize={10}
            fill="currentColor"
            fillOpacity={0.55}
          >
            {formatChartTime(b, showDay)}
          </text>)}

          {series.map(s => {
            const { paths, singles } = buildSegments(s.values, stepSeconds, xOf, yOf)
            return <g key={s.key}>
              {paths.map((d, i) => <path
                key={i}
                d={d}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />)}
              {singles.map((pt, i) => <circle
                key={i}
                cx={pt.x}
                cy={pt.y}
                r={3}
                fill={s.color}
              />)}
            </g>
          })}

          {hoverBucket !== null && <g>
            <line
              x1={xOf(hoverBucket)}
              x2={xOf(hoverBucket)}
              y1={PAD.top}
              y2={PAD.top + PLOT_H}
              stroke="currentColor"
              strokeOpacity={0.28}
              strokeDasharray="2 2"
            />
            {series.map(s => {
              const val = valueBySeries.get(s.key)?.get(hoverBucket)
              if (val === undefined) return null
              return <circle key={s.key} cx={xOf(hoverBucket)} cy={yOf(val)} r={3.5} fill={s.color} />
            })}
          </g>}

          {/* Invisible hit strips for crisp pointer inspection without extra JS listeners. */}
          {buckets.map((b, i) => {
            const x = xOf(b)
            const prevX = i > 0 ? xOf(buckets[i - 1]!) : PAD.left
            const nextX = i < buckets.length - 1 ? xOf(buckets[i + 1]!) : WIDTH - PAD.right
            const left = i === 0 ? PAD.left : (prevX + x) / 2
            const right = i === buckets.length - 1 ? WIDTH - PAD.right : (x + nextX) / 2
            return <rect
              key={b}
              x={left}
              y={PAD.top}
              width={Math.max(4, right - left)}
              height={PLOT_H}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
            />
          })}
        </svg>
      </div>
      <div className="flex min-h-4 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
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
