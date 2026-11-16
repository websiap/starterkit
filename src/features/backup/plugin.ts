import { definePlugin } from '@/server/plugin'

// Admin > Backup. Its RPC methods stay on the Db class (src/server/db.ts): they use the instance's write lock
// and backup tickets. A project cannot disable it.
export default definePlugin({ name: 'backup', required: true, after: ['auth'] })
