// Finishes the app's own demo data for the screenshots of school-payment.md: an obviously invented school, no bank
// names, phone numbers that belong to nobody, and a transfer sent by the demo guardian. On a throwaway copy:
//   bun run seed -- --url http://localhost:5183      (in the copy: 273 invented pupils, four years)
//   bun docs/installer/content/school-payment/contoh-isi.mjs http://localhost:5183
// The guardian then signs in with `guardian` below. contoh-bukti.png is a drawing, not a real transfer.
import { readFileSync } from 'node:fs'
import { site } from '../contoh.mjs'

const session = site(process.argv[2])
const DEMO = 'Password123!@#', guardian = { username: '081200000001', password: 'Contoh-Wali-1' }
const admin = session()
await admin.admin()
await admin.put('/api/admin/settings/schoolpay', { changes: {
  'schoolpay.schoolName': 'SMP Contoh Cendekia', 'schoolpay.schoolAddress': 'Jl. Contoh No. 8, Kota Contoh', 'schoolpay.bankAccounts': 'Bank Contoh 000-111-222 a.n. SMP Contoh Cendekia',
} })
for (const method of (await admin.get('/api/schoolpay/methods')).items.filter(m => m.kind === 'transfer'))
  await admin.put(`/api/schoolpay/methods/${method.id}`, { name: method.sort === 10 ? 'Transfer Bank A' : 'Transfer Bank B', active: true, sort: method.sort })
await admin.post('/api/schoolpay/onboarding/finish')
await admin.post('/api/schoolpay/onboarding/hide')

let number = 100
for (let page = 1; ; page++) {
  const { items } = await admin.get(`/api/schoolpay/students?page=${page}&size=100`)
  for (const { id, nis, name, gender, guardianName, classId } of items)
    await admin.put(`/api/schoolpay/students/${id}`, { nis, name, gender, guardianName, classId, guardianPhone: `0812 0000 ${String(number++).padStart(4, '0')}` })
  if (items.length < 100) break
}

const wali = session()
try { await wali.post('/api/auth/login', guardian) } catch {
  await wali.post('/api/auth/login', { ...guardian, password: DEMO })
  await wali.post('/api/auth/password', { currentPassword: DEMO, newPassword: guardian.password })
  await wali.post('/api/auth/login', guardian)
}
for (const { student, pending } of (await wali.get('/api/schoolpay/portal/children')).items) {
  const data = await wali.get(`/api/schoolpay/portal/students/${student.id}`)
  const line = data.invoices.flatMap(invoice => invoice.lines).find(one => one.month && one.remaining > 0)
  console.log(student.name, student.id, line?.label, line?.remaining)
  if (pending || !line) continue
  const form = new FormData()
  form.set('studentId', String(student.id)); form.set('methodId', String(data.methods[0].id)); form.set('lineIds', String(line.id)); form.set('note', '')
  form.set('file', new File([readFileSync(new URL('contoh-bukti.png', import.meta.url))], 'bukti.png', { type: 'image/png' }))
  await wali.post('/api/schoolpay/requests', form)
}
