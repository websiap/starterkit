import type { HitKind, SebarAyatSummary } from './contract'

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10)
}

export function summary(sql: SqlStorage): SebarAyatSummary {
  const curated = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM sebarayat_curated WHERE active = 1').one()
  const reciters = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM sebarayat_reciters WHERE active = 1').one()
  const imageExports = sql.exec<{ n: number }>("SELECT COALESCE(SUM(count), 0) AS n FROM sebarayat_hits WHERE kind = 'image_export'").one()
  const videoExports = sql.exec<{ n: number }>("SELECT COALESCE(SUM(count), 0) AS n FROM sebarayat_hits WHERE kind = 'video_export'").one()
  return {
    curatedCount: curated.n,
    reciterCount: reciters.n,
    imageExports: imageExports.n,
    videoExports: videoExports.n,
  }
}

export function recordHit(sql: SqlStorage, kind: HitKind, day = todayUtc()): void {
  sql.exec(
    `INSERT INTO sebarayat_hits (day, kind, count)
     VALUES (?, ?, 1)
     ON CONFLICT(day, kind) DO UPDATE SET count = count + 1`,
    day,
    kind,
  )
}
