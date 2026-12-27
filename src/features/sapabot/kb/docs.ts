// Knowledge Base storage, chunking, FTS5 search, and RRF rank fusion.
// Runs inside Durable Object `Db` (synchronous SQLite).
import type { KbDoc, KbDocInput, KbSearchHit } from '../contract'

const TARGET_CHUNK_CHARS = 800

export interface TextChunk {
  heading: string
  content: string
}

/**
 * Splits a document into clean chunks by Markdown headings and paragraph breaks.
 * Keeps each chunk under ~800 characters unless a single paragraph is longer.
 */
export function chunkDocument(title: string, content: string): TextChunk[] {
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const sections: { heading: string; body: string[] }[] = []
  let currentHeading = title.trim()
  let currentLines: string[] = []

  const flushSection = () => {
    const body = currentLines.join('\n').trim()
    if (body) sections.push({ heading: currentHeading, body: body.split(/\n{2,}/) })
    currentLines = []
  }

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/)
    if (headingMatch) {
      flushSection()
      currentHeading = headingMatch[1]!.trim()
    } else {
      currentLines.push(line)
    }
  }
  flushSection()

  const chunks: TextChunk[] = []
  for (const sec of sections) {
    let buf = ''
    for (const para of sec.body) {
      const p = para.trim()
      if (!p) continue
      if (buf && buf.length + p.length + 2 > TARGET_CHUNK_CHARS) {
        chunks.push({ heading: sec.heading, content: buf })
        buf = p
      } else {
        buf = buf ? `${buf}\n\n${p}` : p
      }
    }
    if (buf) chunks.push({ heading: sec.heading, content: buf })
  }

  if (chunks.length === 0 && content.trim()) {
    chunks.push({ heading: title.trim(), content: content.trim().slice(0, TARGET_CHUNK_CHARS) })
  }
  return chunks
}

/** Words of almost any question. They are in many documents and say nothing of what is asked. */
const COMMON_WORDS = new Set((
  'yang apa apakah ada adalah untuk dan dengan dari atau ini itu juga saja aja bisa boleh mau ingin tolong dong saya aku kami kita kamu kak kakak min ' +
  'berapa brp bagaimana gimana gmn kapan mana dimana kalau kalo sudah belum the what how can you your for and are does'
).split(' '))

/**
 * Builds a safe FTS5 trigram query from user input.
 * Each word >= 3 chars is quoted so FTS5 syntax characters cannot throw. A code or a price stays whole (BRW-02, 60.000).
 */
export function ftsQuery(input: string, any = false): string | null {
  const all = (input.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+(?:[.\-/][\p{L}\p{N}]+)*/gu) ?? [])
    .flatMap(word => /\p{N}/u.test(word) ? [word] : word.split(/[.\-/]/))
    .filter(word => word.length >= 3)
  const telling = all.filter(word => !COMMON_WORDS.has(word))
  const words = [...new Set(telling.length ? telling : all)].slice(0, 8)
  return words.length ? words.map(w => `"${w}"`).join(any ? ' OR ' : ' ') : null
}

const likePattern = (input: string) => `%${input.trim().replace(/[\\%_]/g, ch => `\\${ch}`)}%`

export function listKbDocs(sql: SqlStorage): KbDoc[] {
  return sql
    .exec<{
      id: string
      title: string
      content: string
      source_type: string
      source_url: string | null
      updated_at: number
      chunk_count: number
    }>(
      `SELECT d.id, d.title, d.content, d.source_type, d.source_url, d.updated_at,
              (SELECT COUNT(*) FROM sb_kb_chunks c WHERE c.doc_id = d.id) AS chunk_count
       FROM sb_kb_docs d
       ORDER BY d.updated_at DESC`,
    )
    .toArray()
    .map(r => ({
      ...r,
      source_type: (r.source_type === 'web' || r.source_type === 'flywheel' ? r.source_type : 'manual') as KbDoc['source_type'],
    }))
}

export function getKbDoc(sql: SqlStorage, id: string): KbDoc | null {
  const row = sql
    .exec<{
      id: string
      title: string
      content: string
      source_type: string
      source_url: string | null
      updated_at: number
      chunk_count: number
    }>(
      `SELECT d.id, d.title, d.content, d.source_type, d.source_url, d.updated_at,
              (SELECT COUNT(*) FROM sb_kb_chunks c WHERE c.doc_id = d.id) AS chunk_count
       FROM sb_kb_docs d
       WHERE d.id = ?`,
      id,
    )
    .toArray()[0]
  if (!row) return null
  return {
    ...row,
    source_type: (row.source_type === 'web' || row.source_type === 'flywheel' ? row.source_type : 'manual') as KbDoc['source_type'],
  }
}

export function upsertKbDoc(storage: DurableObjectStorage, input: KbDocInput): KbDoc {
  const id = input.id || crypto.randomUUID()
  const now = Date.now()
  const chunks = chunkDocument(input.title, input.content)

  storage.transactionSync(() => {
    const sql = storage.sql
    // Queue old chunks for Vectorize deletion and clean old FTS rows.
    const oldChunks = sql.exec<{ id: number }>('SELECT id FROM sb_kb_chunks WHERE doc_id = ?', id).toArray()
    for (const c of oldChunks) {
      sql.exec('DELETE FROM sb_kb_chunks_fts WHERE rowid = ?', c.id)
      sql.exec('DELETE FROM sb_chunk_vectors WHERE chunk_id = ?', c.id)
      sql.exec('INSERT OR IGNORE INTO sb_vector_deletes (chunk_id) VALUES (?)', c.id)
    }
    sql.exec('DELETE FROM sb_kb_chunks WHERE doc_id = ?', id)

    sql.exec(
      `INSERT INTO sb_kb_docs (id, title, content, source_type, source_url, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         content = excluded.content,
         source_type = excluded.source_type,
         source_url = excluded.source_url,
         updated_at = excluded.updated_at`,
      id,
      input.title,
      input.content,
      input.sourceType ?? 'manual',
      input.sourceUrl ?? null,
      now,
    )

    chunks.forEach((chunk, ord) => {
      const inserted = sql
        .exec<{ id: number }>(
          'INSERT INTO sb_kb_chunks (doc_id, heading, content, ord) VALUES (?, ?, ?, ?) RETURNING id',
          id,
          chunk.heading,
          chunk.content,
          ord,
        )
        .toArray()[0]!
      sql.exec(
        'INSERT INTO sb_kb_chunks_fts (rowid, heading, content) VALUES (?, ?, ?)',
        inserted.id,
        chunk.heading,
        chunk.content,
      )
    })
  })

  return getKbDoc(storage.sql, id)!
}

export function deleteKbDoc(storage: DurableObjectStorage, id: string): boolean {
  let deleted = false
  storage.transactionSync(() => {
    const sql = storage.sql
    const exists = sql.exec<{ id: string }>('SELECT id FROM sb_kb_docs WHERE id = ?', id).toArray()[0]
    if (!exists) return
    const oldChunks = sql.exec<{ id: number }>('SELECT id FROM sb_kb_chunks WHERE doc_id = ?', id).toArray()
    for (const c of oldChunks) {
      sql.exec('DELETE FROM sb_kb_chunks_fts WHERE rowid = ?', c.id)
      sql.exec('DELETE FROM sb_chunk_vectors WHERE chunk_id = ?', c.id)
      sql.exec('INSERT OR IGNORE INTO sb_vector_deletes (chunk_id) VALUES (?)', c.id)
    }
    sql.exec('DELETE FROM sb_kb_docs WHERE id = ?', id)
    deleted = true
  })
  return deleted
}

/** Keyword search over `sb_kb_chunks_fts` (AND → OR → LIKE fallback for short queries). */
export function searchKbFts(sql: SqlStorage, query: string, limit = 5): KbSearchHit[] {
  const trimmed = query.trim()
  if (!trimmed) return []

  const runFts = (q: string) =>
    sql
      .exec<{
        chunkId: number
        docId: string
        docTitle: string
        heading: string
        content: string
        rank: number
      }>(
        `SELECT c.id AS chunkId, c.doc_id AS docId, d.title AS docTitle, c.heading, c.content, f.rank AS rank
         FROM sb_kb_chunks_fts f
         JOIN sb_kb_chunks c ON c.id = f.rowid
         JOIN sb_kb_docs d ON d.id = c.doc_id
         WHERE sb_kb_chunks_fts MATCH ?
         ORDER BY f.rank
         LIMIT ?`,
        q,
        limit,
      )
      .toArray()

  const qAll = ftsQuery(trimmed, false)
  let rows = qAll ? runFts(qAll) : []
  if (rows.length === 0) {
    const qAny = ftsQuery(trimmed, true)
    if (qAny && qAny !== qAll) rows = runFts(qAny)
  }

  if (rows.length > 0) {
    // Convert FTS5 negative bm25 rank into a normalized 0..1 score (best hit ~0.95).
    return rows.map((r, idx) => ({
      chunkId: r.chunkId,
      docId: r.docId,
      docTitle: r.docTitle,
      heading: r.heading,
      content: r.content,
      score: Number((1 / (1 + idx * 0.25)).toFixed(3)),
    }))
  }

  // Fallback for very short queries (< 3 chars) or punctuation-heavy terms.
  const pat = likePattern(trimmed)
  const likeRows = sql
    .exec<{ chunkId: number; docId: string; docTitle: string; heading: string; content: string }>(
      `SELECT c.id AS chunkId, c.doc_id AS docId, d.title AS docTitle, c.heading, c.content
       FROM sb_kb_chunks c
       JOIN sb_kb_docs d ON d.id = c.doc_id
       WHERE c.heading LIKE ? ESCAPE '\\' OR c.content LIKE ? ESCAPE '\\'
       LIMIT ?`,
      pat,
      pat,
      limit,
    )
    .toArray()

  return likeRows.map((r, idx) => ({
    ...r,
    score: Number((0.7 / (1 + idx * 0.25)).toFixed(3)),
  }))
}

export function getKbChunksByIds(sql: SqlStorage, ids: number[]): KbSearchHit[] {
  if (ids.length === 0) return []
  const placeholders = ids.map(() => '?').join(',')
  const rows = sql
    .exec<{ chunkId: number; docId: string; docTitle: string; heading: string; content: string }>(
      `SELECT c.id AS chunkId, c.doc_id AS docId, d.title AS docTitle, c.heading, c.content
       FROM sb_kb_chunks c
       JOIN sb_kb_docs d ON d.id = c.doc_id
       WHERE c.id IN (${placeholders})`,
      ...ids,
    )
    .toArray()
  const byId = new Map(rows.map(r => [r.chunkId, r]))
  return ids
    .map((id, idx) => {
      const r = byId.get(id)
      return r ? { ...r, score: Number((1 / (1 + idx * 0.2)).toFixed(3)) } : null
    })
    .filter((x): x is KbSearchHit => x !== null)
}

/** Reciprocal Rank Fusion (RRF) of keyword (FTS5) and semantic (Vectorize) ranked chunk IDs. */
export function fuseRanked(ftsIds: number[], vectorIds: number[], limit = 5, k = 60): number[] {
  const scores = new Map<number, number>()
  ftsIds.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1)))
  vectorIds.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1)))
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => id)
}
