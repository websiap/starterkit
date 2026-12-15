import type {
  CuratedInput,
  CuratedTheme,
  CuratedVerse,
  HitKind,
  Reciter,
  ReciterInput,
  SebarAyatSummary,
} from './contract'
import { INITIAL_CURATED_VERSES } from './lib/curatedSeed'
import { INITIAL_RECITERS } from './lib/reciterSeed'

// Per-DO-instance in-memory caches keyed by SqlStorage so tests with fresh storage never leak across runs.
// Because Db is a singleton DO, invalidating on every write guarantees 0 stale reads while cutting SQLite rows read to ~0.
const curatedCache = new WeakMap<SqlStorage, { active?: CuratedVerse[]; all?: CuratedVerse[] }>()
const recitersCache = new WeakMap<SqlStorage, { active?: Reciter[]; all?: Reciter[] }>()

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10)
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 12)}`
}

export function listCurated(sql: SqlStorage, onlyActive = true): CuratedVerse[] {
  const entry = curatedCache.get(sql)
  const cached = onlyActive ? entry?.active : entry?.all
  if (cached) return cached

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

  const result: CuratedVerse[] =
    rows.length === 0 && onlyActive
      ? INITIAL_CURATED_VERSES.map((r, i) => ({
          id: r.id,
          surah: r.surah,
          fromAyah: r.from_ayah,
          toAyah: r.to_ayah,
          theme: r.theme,
          title: r.title,
          sortOrder: i,
          active: true,
        }))
      : rows.map((r) => ({
          id: r.id,
          surah: r.surah,
          fromAyah: r.from_ayah,
          toAyah: r.to_ayah,
          theme: r.theme,
          title: r.title,
          sortOrder: r.sort_order,
          active: r.active === 1,
        }))

  const next = entry ?? {}
  if (onlyActive) next.active = result
  else next.all = result
  curatedCache.set(sql, next)
  return result
}

export function saveCurated(sql: SqlStorage, input: CuratedInput, id?: string): CuratedVerse | null {
  if (id) {
    const exists = sql.exec<{ id: string }>('SELECT id FROM sebarayat_curated WHERE id = ?', id).toArray()
    if (exists.length === 0) return null
    sql.exec(
      `UPDATE sebarayat_curated
       SET surah = ?, from_ayah = ?, to_ayah = ?, theme = ?, title = ?, sort_order = ?, active = ?
       WHERE id = ?`,
      input.surah,
      input.fromAyah,
      input.toAyah,
      input.theme,
      input.title,
      input.sortOrder,
      input.active ? 1 : 0,
      id,
    )
    curatedCache.delete(sql)
    return { id, ...input }
  }

  const newId = makeId('cur')
  sql.exec(
    `INSERT INTO sebarayat_curated (id, surah, from_ayah, to_ayah, theme, title, sort_order, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    newId,
    input.surah,
    input.fromAyah,
    input.toAyah,
    input.theme,
    input.title,
    input.sortOrder,
    input.active ? 1 : 0,
  )
  curatedCache.delete(sql)
  return { id: newId, ...input }
}

export function deleteCurated(sql: SqlStorage, id: string): boolean {
  const exists = sql.exec<{ id: string }>('SELECT id FROM sebarayat_curated WHERE id = ?', id).toArray()
  if (exists.length === 0) return false
  sql.exec('DELETE FROM sebarayat_curated WHERE id = ?', id)
  curatedCache.delete(sql)
  return true
}

export function seedCurated(sql: SqlStorage): number {
  let inserted = 0
  for (let i = 0; i < INITIAL_CURATED_VERSES.length; i++) {
    const r = INITIAL_CURATED_VERSES[i]
    const exists = sql.exec<{ id: string }>('SELECT id FROM sebarayat_curated WHERE id = ?', r.id).toArray()
    if (exists.length > 0) continue
    sql.exec(
      `INSERT INTO sebarayat_curated (id, surah, from_ayah, to_ayah, theme, title, sort_order, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      r.id,
      r.surah,
      r.from_ayah,
      r.to_ayah,
      r.theme,
      r.title,
      i,
    )
    inserted++
  }
  if (inserted > 0) curatedCache.delete(sql)
  return inserted
}

export function listReciters(sql: SqlStorage, onlyActive = true): Reciter[] {
  const entry = recitersCache.get(sql)
  const cached = onlyActive ? entry?.active : entry?.all
  if (cached) return cached

  const rows = sql
    .exec<{
      id: string
      slug: string
      name: string
      audio_base_url: string
      quran_com_id: number | null
      sort_order: number
      active: number
    }>(
      onlyActive
        ? 'SELECT id, slug, name, audio_base_url, quran_com_id, sort_order, active FROM sebarayat_reciters WHERE active = 1 ORDER BY sort_order ASC, name ASC'
        : 'SELECT id, slug, name, audio_base_url, quran_com_id, sort_order, active FROM sebarayat_reciters ORDER BY sort_order ASC, name ASC',
    )
    .toArray()

  const result: Reciter[] =
    rows.length === 0 && onlyActive
      ? INITIAL_RECITERS.map((r, i) => ({
          id: r.id,
          slug: r.slug,
          name: r.name,
          audioBaseUrl: r.audio_base_url,
          quranComId: r.quran_com_id,
          sortOrder: i,
          active: true,
        }))
      : rows.map((r) => ({
          id: r.id,
          slug: r.slug,
          name: r.name,
          audioBaseUrl: r.audio_base_url,
          quranComId: r.quran_com_id,
          sortOrder: r.sort_order,
          active: r.active === 1,
        }))

  const next = entry ?? {}
  if (onlyActive) next.active = result
  else next.all = result
  recitersCache.set(sql, next)
  return result
}

export function saveReciter(sql: SqlStorage, input: ReciterInput, id?: string): { ok: true; item: Reciter } | { ok: false; reason: 'not_found' | 'duplicate_slug' } {
  const dup = sql
    .exec<{ id: string }>('SELECT id FROM sebarayat_reciters WHERE slug = ?', input.slug)
    .toArray()
  if (dup.length > 0 && dup[0].id !== id) {
    return { ok: false, reason: 'duplicate_slug' }
  }

  if (id) {
    const exists = sql.exec<{ id: string }>('SELECT id FROM sebarayat_reciters WHERE id = ?', id).toArray()
    if (exists.length === 0) return { ok: false, reason: 'not_found' }
    sql.exec(
      `UPDATE sebarayat_reciters
       SET slug = ?, name = ?, audio_base_url = ?, quran_com_id = ?, sort_order = ?, active = ?
       WHERE id = ?`,
      input.slug,
      input.name,
      input.audioBaseUrl,
      input.quranComId,
      input.sortOrder,
      input.active ? 1 : 0,
      id,
    )
    recitersCache.delete(sql)
    return { ok: true, item: { id, ...input } }
  }

  const newId = makeId('rec')
  sql.exec(
    `INSERT INTO sebarayat_reciters (id, slug, name, audio_base_url, quran_com_id, sort_order, active)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    newId,
    input.slug,
    input.name,
    input.audioBaseUrl,
    input.quranComId,
    input.sortOrder,
    input.active ? 1 : 0,
  )
  recitersCache.delete(sql)
  return { ok: true, item: { id: newId, ...input } }
}

export function deleteReciter(sql: SqlStorage, id: string): boolean {
  const exists = sql.exec<{ id: string }>('SELECT id FROM sebarayat_reciters WHERE id = ?', id).toArray()
  if (exists.length === 0) return false
  sql.exec('DELETE FROM sebarayat_reciters WHERE id = ?', id)
  recitersCache.delete(sql)
  return true
}

export function seedReciters(sql: SqlStorage): number {
  let inserted = 0
  for (let i = 0; i < INITIAL_RECITERS.length; i++) {
    const r = INITIAL_RECITERS[i]
    const exists = sql
      .exec<{ id: string }>('SELECT id FROM sebarayat_reciters WHERE id = ? OR slug = ?', r.id, r.slug)
      .toArray()
    if (exists.length > 0) continue
    sql.exec(
      `INSERT INTO sebarayat_reciters (id, slug, name, audio_base_url, quran_com_id, sort_order, active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      r.id,
      r.slug,
      r.name,
      r.audio_base_url,
      r.quran_com_id,
      i,
    )
    inserted++
  }
  if (inserted > 0) recitersCache.delete(sql)
  return inserted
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
