/** Shapes shared by the backup routes and the admin page. No server imports. */
export type BackupInfo = { sizeBytes: number; tables: { name: string; rows: number }[]; excludedRows: string[] }
