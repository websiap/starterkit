import type { CuratedTheme, CuratedVerse, HitKind, SebarAyatSummary } from './contract'
import { INITIAL_CURATED_VERSES } from './lib/curatedSeed'

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10)
}

export function listCurated(sql: SqlStorage, onlyActive = true): CuratedVerse[] {
  const rows = sql
    .exec<{
      id: string
      surah: number
      from_ayah: number
      to_ayah: number
      theme: CuratedTheme
      title: string
      sort_order: number
      active: number
    }>(
      onlyActive
        ? 'SELECT id, surah, from_ayah, to_ayah, theme, title, sort_order, active FROM sebarayat_curated WHERE active = 1 ORDER BY sort_order ASC, surah ASC, from_ayah ASC'
        : 'SELECT id, surah, from_ayah, to_ayah, theme, title, sort_order, active FROM sebarayat_curated ORDER BY sort_order ASC, surah ASC, from_ayah ASC',
    )
    .toArray()

  if (rows.length === 0 && onlyActive) {
    // Fallback to built-in curated list when DB has not been customized yet.
    return INITIAL_CURATED_VERSES.map((r, i) => ({
      id: r.id,
      surah: r.surah,
      fromAyah: r.from_ayah,
      toAyah: r.to_ayah,
      theme: r.theme,
      title: r.title,
      sortOrder: i,
      active: true,
    }))
  }

  return rows.map((r) => ({
    id: r.id,
    surah: r.surah,
    fromAyah: r.from_ayah,
    toAyah: r.to_ayah,
    theme: r.theme,
    title: r.title,
    sortOrder: r.sort_order,
    active: r.active === 1,
  }))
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
