function parseDbTime(value: string): Date {
  if (value.includes('T')) return new Date(value.endsWith('Z') ? value : `${value}Z`)
  return new Date(value.replace(' ', 'T') + 'Z')
}

export function relativeTime(value: string | null): string {
  if (!value) return 'Belum pernah'
  const then = parseDbTime(value)
  const diffMs = Date.now() - then.getTime()
  const diffMin = Math.floor(diffMs / 60_000)

  if (diffMin < 1) return 'Baru saja'
  if (diffMin < 60) return `${diffMin} menit lalu`

  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr} jam lalu`

  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 7) return `${diffDay} hari lalu`

  const diffWk = Math.floor(diffDay / 7)
  if (diffWk < 5) return `${diffWk} minggu lalu`

  const diffMo = Math.floor(diffDay / 30)
  if (diffMo < 12) return `${diffMo} bulan lalu`

  const diffYr = Math.floor(diffDay / 365)
  return `${diffYr} tahun lalu`
}

export function scanCountText(count: number): string {
  if (count === 0) return 'Belum ada scan'
  return `${count} scan`
}
