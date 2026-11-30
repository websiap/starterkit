// Reading a YouTube watch page (Worker side). Pure, for tests.

/** `"lengthSeconds":"123"`, then `"approxDurationMs":"123000"`, then an ISO 8601 `"duration":"PT2M3S"`. Null if none. */
export function durationFromWatchPage(html: string): number | null {
  const length = /"lengthSeconds"\s*:\s*"(\d+)"/.exec(html)
  if (length) return Number(length[1])
  const approx = /"approxDurationMs"\s*:\s*"(\d+)"/.exec(html)
  if (approx) return Math.round(Number(approx[1]) / 1000)
  const iso = /"duration"\s*:\s*"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/.exec(html)
  if (iso && (iso[1] || iso[2] || iso[3])) return Number(iso[1] ?? 0) * 3600 + Number(iso[2] ?? 0) * 60 + Number(iso[3] ?? 0)
  return null
}
