/** Shapes shared by the backup routes and the admin page. No server imports. */
export type BackupInfo = DatabaseInfo & {
  /** Whether the Worker binds an R2 bucket: uploaded files exist that no backup file holds. */
  files: boolean
}
/** What the database answers; the route adds the rest. */
export type DatabaseInfo = { sizeBytes: number; tables: { name: string; rows: number }[]; excludedRows: string[] }

/** `full`: schema and rows. `schema`: schema only (plus the `_migrations` rows, so a loaded copy does not rerun them). */
export const BACKUP_MODES = ['full', 'schema'] as const
export type BackupMode = (typeof BACKUP_MODES)[number]
export const isBackupMode = (value: unknown): value is BackupMode => (BACKUP_MODES as readonly unknown[]).includes(value)
