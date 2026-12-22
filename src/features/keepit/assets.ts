// Files: their rows (the bytes are in R2, routes and jobs.ts move them). Runs inside the Durable Object, except
// `objectKey` and `deleteUserFiles`, which run in the Worker too.
import type { StoredFile } from './contract'
import { queueJob } from './jobs'

const DAY = 24 * 60 * 60 * 1000

/** Where a file's bytes are in R2. The trigger on `kp_assets` (schema.ts) writes the same key. */
export const objectKey = (userId: number, id: string) => `${userId}/${id}`

/** Records an upload. Nothing uses it yet: without a bookmark it goes after a day. */
export function createAsset(sql: SqlStorage, userId: number, file: StoredFile & { id: string }): null {
  sql.exec("INSERT INTO kp_assets (id, user_id, type, content_type, size, file_name) VALUES (?, ?, 'unknown', ?, ?, ?)", file.id, userId, file.contentType, file.size, file.fileName)
  queueJob(sql, 'orphan', file.id, Date.now() + DAY)
  return null
}

export function getAsset(sql: SqlStorage, userId: number, id: string): StoredFile | null {
  const row = sql.exec<{ content_type: string; size: number; file_name: string | null }>('SELECT content_type, size, file_name FROM kp_assets WHERE id = ? AND user_id = ?', id, userId).toArray()[0]
  return row ? { contentType: row.content_type, size: row.size, fileName: row.file_name } : null
}

/** An upload of the user that no bookmark has taken. */
export const freeAsset = (sql: SqlStorage, userId: number, id: string) =>
  sql.exec<{ content_type: string }>('SELECT content_type FROM kp_assets WHERE id = ? AND user_id = ? AND bookmark_id IS NULL', id, userId).toArray()[0] ?? null

/** Gives a free upload to its bookmark. */
export function attachAsset(sql: SqlStorage, id: string, bookmarkId: string, { fileName, sourceUrl }: { fileName: string | null; sourceUrl: string | null }) {
  sql.exec("UPDATE kp_assets SET bookmark_id = ?, type = 'bookmarkAsset', file_name = coalesce(?, file_name), source_url = ? WHERE id = ?", bookmarkId, fileName, sourceUrl, id)
  sql.exec("DELETE FROM kp_jobs WHERE kind = 'orphan' AND ref = ?", id)
}

/** Deletes every file of an account that is gone. */
export async function deleteUserFiles(files: R2Bucket, userId: number) {
  for (let more = true; more;) {
    // Always the first page: what it listed is deleted by the next turn.
    const page = await files.list({ prefix: `${userId}/` })
    if (page.objects.length) await files.delete(page.objects.map(object => object.key))
    more = page.truncated
  }
}
