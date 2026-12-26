// Fills a throwaway copy of the app with one invented family, for the screenshots of silsilah.md:
//   bun docs/installer/content/silsilah/contoh-isi.mjs http://localhost:5185
// The portraits (contoh-foto-*.jpg) are drawings, never a person.
import { readFileSync } from 'node:fs'
import { site } from '../contoh.mjs'

const session = site(process.argv[2]), admin = session()
await admin.admin()
if ((await admin.get('/api/silsilah/tree')).people.length) throw new Error('Silsilah ini sudah berisi.')
await admin.put('/api/admin/settings/silsilah', { changes: { 'silsilah.title': 'Keluarga Contoh' } })
const ids = {}
/** `ties`: [role of the new person, whose, wedding day?]. */
async function add(name, gender, born, photo, ties = [], more = {}) {
  const { person } = await admin.post('/api/silsilah/people', {
    displayName: name, gender, birthDate: born.length === 4 ? `${born}-01-01` : born, birthDatePrecision: born.length === 4 ? 'year' : 'exact', ...more,
    relations: ties.map(([role, of, marriageDate]) => ({ ofPersonId: ids[of], role, ...(marriageDate && { marriageDate }) })),
  })
  ids[name] = person.id
  if (!photo) return
  const form = new FormData()
  form.set('file', new File([readFileSync(new URL(`contoh-foto-${photo}.jpg`, import.meta.url))], 'foto.jpg', { type: 'image/jpeg' }))
  await admin.post(`/api/silsilah/people/${person.id}/photo`, form)
}
await add('Kakek Darmo', 'male', '1938', 1, [], { deathDate: '2010-05-17', isDeceased: true, city: 'Kota Contoh', notes: 'Dulu guru desa. Suka bercerita tentang masa kecilnya kepada cucu-cucunya.' })
await add('Nenek Sarinem', 'female', '1942', 2, [['wife', 'Kakek Darmo', '1960-08-20']])
await add('Bagyo', 'male', '1962-03-11', 3, [['son', 'Kakek Darmo'], ['son', 'Nenek Sarinem']])
await add('Lastri', 'female', '1965-07-02', 4, [['wife', 'Bagyo', '1988-06-12']])
await add('Wening', 'female', '1966-11-25', 5, [['daughter', 'Kakek Darmo'], ['daughter', 'Nenek Sarinem']])
await add('Tarno', 'male', '1963-01-30', 6, [['husband', 'Wening', '1990-09-02']])
await add('Galih', 'male', '1990-04-18', 7, [['son', 'Bagyo'], ['son', 'Lastri']])
await add('Melati', 'female', '1993-12-05', 8, [['daughter', 'Bagyo'], ['daughter', 'Lastri']])
await add('Jaka', 'male', '1992-02-14', 9, [['son', 'Tarno'], ['son', 'Wening']])
await add('Sekar', 'female', '1996-08-09', 10, [['daughter', 'Tarno'], ['daughter', 'Wening']])

// A relative who may edit, and "Ini saya" for the terms of kinship.
await admin.post('/api/admin/users', { username: 'melati', password: 'Password123!@#', role: 'member' })
await admin.post('/api/admin/users', { username: 'jaka', password: 'Password123!@#', role: 'member' })
const { accounts } = await admin.get('/api/silsilah/access')
for (const row of accounts) await admin.patch(`/api/silsilah/access/${row.userId}`, { ...(row.username === 'melati' && { canEdit: true }), personId: ids[{ admin: 'Galih', melati: 'Melati', jaka: 'Jaka' }[row.username]] })
const melati = session()
await melati.post('/api/auth/login', { username: 'melati', password: 'Password123!@#' })
await melati.post('/api/auth/password', { currentPassword: 'Password123!@#', newPassword: 'Contoh-Silsilah-1' })
await melati.post('/api/auth/login', { username: 'melati', password: 'Contoh-Silsilah-1' })
console.log(JSON.stringify(ids))
console.log((await admin.post('/api/silsilah/shares', { label: 'Untuk sepupu jauh', days: 30 })).path)
