import { definePlugin } from '@/server/plugin'

// Admin > Backup. Its RPC methods stay on the Db class (src/server/db.ts): they use the instance's write lock
// and backup tickets. A project cannot disable it.
export default definePlugin({
  name: 'backup', required: true, after: ['auth'],
  migrations: [
    {
      // Backup export codes already used (BACKUP_EXPORT_CODE): their SHA-256 only, so a code works once.
      name: 'backup_0001_export_codes',
      sql: `CREATE TABLE backup_export_codes (
    code_hash TEXT PRIMARY KEY CHECK(length(code_hash) = 64),
    used_at INTEGER NOT NULL
  );`,
    },
  ],
  // Only meaningful to the Worker that issued them: a restored database starts without them.
  rowlessTables: ['backup_export_codes'],
})
