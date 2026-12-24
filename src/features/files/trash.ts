// Runs inside the Db Durable Object. `photo_trash` holds the R2 keys of photos whose row was deleted or that a correction dropped;
// triggers fill it (absensi_0009), because a deleted account takes its rows along by ON DELETE CASCADE and no code sees their keys.

/** The most keys one R2 delete call takes. */
const BATCH = 1000

export const photoTrash = (sql: SqlStorage): { id: number; key: string }[] =>
  sql.exec<{ id: number; key: string }>('SELECT id, key FROM photo_trash ORDER BY id LIMIT ?', BATCH).toArray().map(({ id, key }) => ({ id, key }))

/** Forgets the keys up to `lastId`, after their objects were deleted. */
export function forgetPhotoTrash(sql: SqlStorage, lastId: number): void {
  sql.exec('DELETE FROM photo_trash WHERE id <= ?', lastId)
}
