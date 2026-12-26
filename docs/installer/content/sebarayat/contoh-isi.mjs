// Prepares a throwaway copy of the app for the screenshots of sebarayat.md: the app's own list of chosen verses, stored
// so that the admin's page shows it. No verse is typed here: every text in the pictures is what the app renders itself.
//   bun docs/installer/content/sebarayat/contoh-isi.mjs http://localhost:5186
import { site } from '../contoh.mjs'

const admin = site(process.argv[2])()
await admin.admin()
console.log(JSON.stringify(await admin.post('/api/admin/sebarayat/curated/seed')).slice(0, 200))
