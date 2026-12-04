import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import { PASSWORD, call } from '../../../tests/helpers'
import { lineIsDue, type Dashboard, type Guardian, type GuardianChild, type GuardianStudent, type Me, type PaymentMethod, type PaymentRequest, type PaymentType, type Receipt, type RequestRow } from './contract'
import { school, withSql } from './test-support'

const ORIGIN = 'http://localhost'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])
const HTML = new Uint8Array(new TextEncoder().encode('<html><script>alert(1)</script></html>'))

/** SPP 300k for Rina and Budi (7A), a transfer method, a kasir, and a guardian account linked to Rina. */
async function setup() {
  const s = await school()
  const spp = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'SPP', kind: 'monthly', amount: 300000 }))
  const rina = await s.add('1001', 'Rina')
  const budi = await s.add('1002', 'Budi')
  await s.send('POST', '/api/schoolpay/invoices/generate', { typeId: spp.id })
  const transfer = await s.json<PaymentMethod>(s.send('POST', '/api/schoolpay/methods', { name: 'Transfer BSI', kind: 'transfer' }))
  const kasir = await s.member('kasir1', true)
  const wali = await s.member('wali1')
  await s.send('POST', `/api/schoolpay/students/${rina.id}/guardians`, { userId: wali.id })
  const view = (studentId: number, cookie = wali.cookie) => s.send('GET', `/api/schoolpay/portal/students/${studentId}`, undefined, cookie)
  const lineIds = async (months: number[]) => {
    const data = await (await view(rina.id)).json<GuardianStudent>()
    return months.map(month => data.invoices[0]!.lines.find(line => line.month === month)!.id)
  }
  const submit = (fields: Record<string, string>, bytes: Uint8Array<ArrayBuffer> = JPEG, cookie = wali.cookie) => {
    const form = new FormData()
    for (const [key, value] of Object.entries(fields)) form.set(key, value)
    form.set('file', new File([bytes], 'bukti.jpg'))
    return exports.default.fetch(new Request(`${ORIGIN}/api/schoolpay/requests`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
  }
  const request = async (months: number[], cookie = wali.cookie) =>
    (await submit({ studentId: String(rina.id), methodId: String(transfer.id), lineIds: (await lineIds(months)).join(','), note: 'Transfer dari BSI' }, JPEG, cookie)).json<PaymentRequest>()
  // R2 is not emptied between tests: compare counts.
  const objects = async () => (await env.PRIVATE_FILES.list()).objects.length
  return { ...s, spp, rina, budi, transfer, kasir, wali, view, lineIds, submit, request, objects }
}

describe('guardian accounts', () => {
  it('links a new account by phone number, which signs in with the number typed any common way', async () => {
    const c = await setup()
    const response = await c.send('POST', `/api/schoolpay/students/${c.budi.id}/guardians`, { phone: '0812-3456-7890', password: PASSWORD })
    expect(response.status).toBe(201)
    expect((await response.json<{ items: Guardian[] }>()).items.map(g => g.username)).toEqual(['6281234567890'])
    // A sibling's guardian: the same number links the same account.
    await c.send('POST', `/api/schoolpay/students/${c.rina.id}/guardians`, { phone: '+62 812 3456 7890' })
    expect((await c.json<{ items: Guardian[] }>(c.send('GET', `/api/schoolpay/students/${c.rina.id}/guardians`))).items.map(g => g.username)).toEqual(['6281234567890', 'wali1'])
    const login = await call('/api/auth/login', { method: 'POST', body: { username: '0812 3456 7890', password: PASSWORD } })
    expect(login.status).toBe(200)
    // A new account must change its first password before anything else; its role shows after that.
    expect((await login.json<{ user: { username: string } }>()).user.username).toBe('6281234567890')
    expect((await call('/api/auth/login', { method: 'POST', body: { username: 'owner', password: PASSWORD } })).status).toBe(200)
  })

  it('refuses a kasir or admin account as guardian, and unlinking takes the role away', async () => {
    const c = await setup()
    expect((await c.send('POST', `/api/schoolpay/students/${c.budi.id}/guardians`, { userId: c.kasir.id })).status).toBe(409)
    expect((await c.send('POST', `/api/schoolpay/students/${c.rina.id}/guardians`, { userId: c.wali.id })).status).toBe(409)
    expect((await c.send('POST', `/api/schoolpay/students/${c.rina.id}/guardians`, { userId: c.wali.id }, c.kasir.cookie)).status).toBe(403)
    expect((await c.send('DELETE', `/api/schoolpay/students/${c.rina.id}/guardians/${c.wali.id}`)).status).toBe(200)
    expect((await c.json<Me>(c.send('GET', '/api/schoolpay/me', undefined, c.wali.cookie))).role).toBe(null)
  })
})

describe('the portal', () => {
  it('shows only linked students, without staff pages', async () => {
    const c = await setup()
    const children = await c.json<{ items: GuardianChild[] }>(c.send('GET', '/api/schoolpay/portal/children', undefined, c.wali.cookie))
    expect(children.items.map(child => [child.student.name, child.remaining, child.savings, child.pending])).toEqual([['Rina', 12 * 300000, 0, 0]])
    const { today } = await c.json<Me>(c.send('GET', '/api/schoolpay/me', undefined, c.wali.cookie))
    const dueMonths = [7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6].filter(month => lineIsDue({ month, yearName: c.year.name }, today)).length
    expect(children.items[0]!.due).toBe(dueMonths * 300000)
    const data = await (await c.view(c.rina.id)).json<GuardianStudent>()
    expect(data.invoices[0]!.lines.length).toBe(12)
    expect(data.methods.map(m => m.name)).toEqual(['Transfer BSI'])
    expect((await c.view(c.budi.id)).status).toBe(404)
    expect((await c.send('GET', `/api/schoolpay/students/${c.rina.id}/invoices`, undefined, c.wali.cookie)).status).toBe(403)
    expect((await c.send('GET', '/api/schoolpay/cashier/1', undefined, c.wali.cookie)).status).toBe(403)
    expect((await c.view(c.rina.id, c.kasir.cookie)).status).toBe(403)
  })
})

describe('transfer requests', () => {
  it('a guardian sends a request with a proof; staff see the proof and approve it into a transaction', async () => {
    const c = await setup()
    const before = await c.objects()
    const sent = await c.request([7, 8])
    expect(sent).toMatchObject({ status: 'menunggu', total: 600000, guardian: 'wali1', methodName: 'Transfer BSI', note: 'Transfer dari BSI', proofType: 'image/jpeg' })
    expect(sent.lines.map(line => [line.label, line.amount])).toEqual([['Juli 2026', 300000], ['Agustus 2026', 300000]])
    expect(await c.objects()).toBe(before + 1)
    // Lines in a pending request cannot go into another one.
    expect((await c.submit({ studentId: String(c.rina.id), methodId: String(c.transfer.id), lineIds: (await c.lineIds([8, 9])).join(',') })).status).toBe(409)
    expect(await c.objects()).toBe(before + 1)

    const proof = await c.send('GET', `/api/schoolpay/requests/${sent.id}/proof`, undefined, c.kasir.cookie)
    expect(proof.status).toBe(200)
    expect(proof.headers.get('content-type')).toBe('image/jpeg')
    expect(proof.headers.get('cache-control')).toBe('private, no-store')
    expect(new Uint8Array(await proof.arrayBuffer())).toEqual(JPEG)

    const queue = await c.json<ListPage<RequestRow>>(c.send('GET', '/api/schoolpay/requests?status=menunggu', undefined, c.kasir.cookie))
    expect(queue.items.map(row => row.id)).toEqual([sent.id])
    expect((await c.json<Dashboard>(c.send('GET', '/api/schoolpay/dashboard'))).pendingRequests).toBe(1)

    const approved = await c.json<PaymentRequest>(c.send('POST', `/api/schoolpay/requests/${sent.id}/approve`, {}, c.kasir.cookie))
    expect(approved).toMatchObject({ status: 'disetujui', decidedBy: 'kasir1' })
    const receipt = await c.json<Receipt>(c.send('GET', `/api/schoolpay/payments/${approved.transaction!.id}`))
    expect(receipt).toMatchObject({ total: 600000, methodName: 'Transfer BSI', recordedBy: 'kasir1', note: `Transfer wali #${sent.id}` })
    const after = await (await c.view(c.rina.id)).json<GuardianStudent>()
    expect(after.invoices[0]!.lines.filter(line => line.state === 'lunas').map(line => line.month)).toEqual([7, 8])
    expect(after.receipts.map(r => r.number)).toEqual([receipt.number])
    expect((await c.send('POST', `/api/schoolpay/requests/${sent.id}/approve`, {})).status).toBe(409)
  })

  it('approval fails when a line was paid meanwhile; staff reject with a reason; a guardian cancels their own', async () => {
    const c = await setup()
    const first = await c.request([7])
    const [july] = await c.lineIds([7])
    const cash = (await c.json<{ items: PaymentMethod[] }>(c.send('GET', '/api/schoolpay/methods'))).items.find(m => m.kind === 'cash')!.id
    await c.send('POST', '/api/schoolpay/payments', { studentId: c.rina.id, methodId: cash, lines: [{ lineId: july, amount: 300000 }] })
    const refused = await c.send('POST', `/api/schoolpay/requests/${first.id}/approve`, {})
    expect(refused.status).toBe(409)
    expect((await refused.json<{ error: string }>()).error).toContain('Tidak bisa disetujui')
    expect((await c.send('POST', `/api/schoolpay/requests/${first.id}/reject`, {})).status).toBe(400)
    const rejected = await c.json<PaymentRequest>(c.send('POST', `/api/schoolpay/requests/${first.id}/reject`, { reason: 'Sudah dibayar tunai' }))
    expect(rejected).toMatchObject({ status: 'ditolak', rejectReason: 'Sudah dibayar tunai', transaction: null })

    const second = await c.request([9])
    expect((await c.send('POST', `/api/schoolpay/requests/${second.id}/cancel`, {})).status).toBe(403)
    expect((await c.json<PaymentRequest>(c.send('POST', `/api/schoolpay/requests/${second.id}/cancel`, {}, c.wali.cookie))).status).toBe('dibatalkan')
    const mine = await c.json<ListPage<RequestRow>>(c.send('GET', '/api/schoolpay/requests', undefined, c.wali.cookie))
    expect(mine.items.map(row => row.status)).toEqual(['dibatalkan', 'ditolak'])

    // Staff see transfers still waiting first, then the rest newest first; by date when asked.
    const third = await c.request([10])
    const fourth = await c.request([11])
    await c.send('POST', `/api/schoolpay/requests/${fourth.id}/cancel`, {}, c.wali.cookie)
    await withSql(sql => sql.exec("UPDATE schoolpay_students SET guardian_name = 'Ibu Sari', guardian_phone = 'wali1' WHERE id = ?", c.rina.id))
    const queue = await c.json<ListPage<RequestRow>>(c.send('GET', '/api/schoolpay/requests', undefined, c.kasir.cookie))
    expect(queue.items.map(row => row.id)).toEqual([third.id, fourth.id, second.id, first.id])
    expect(queue.items[0]!.guardian).toBe('Ibu Sari · wali1')
    const oldest = await c.json<ListPage<RequestRow>>(c.send('GET', '/api/schoolpay/requests?sort=created', undefined, c.kasir.cookie))
    expect(oldest.items[0]!.id).toBe(first.id)
  })

  it('refuses a file that is not a photo or PDF, lines of another student, and a request or proof of someone else', async () => {
    const c = await setup()
    const before = await c.objects()
    const fields = { studentId: String(c.rina.id), methodId: String(c.transfer.id), lineIds: (await c.lineIds([7])).join(',') }
    expect((await c.submit(fields, HTML)).status).toBe(415)
    const budiLine = await withSql(sql => sql.exec<{ id: number }>('SELECT l.id FROM schoolpay_invoice_lines l JOIN schoolpay_invoices i ON i.id = l.invoice_id WHERE i.student_id = ? LIMIT 1', c.budi.id).one().id)
    expect((await c.submit({ ...fields, lineIds: String(budiLine) })).status).toBe(409)
    expect((await c.submit({ ...fields, studentId: String(c.budi.id) })).status).toBe(404)
    expect(await c.objects()).toBe(before)
    const sent = await c.request([7])
    const other = await c.member('wali2')
    await c.send('POST', `/api/schoolpay/students/${c.budi.id}/guardians`, { userId: other.id })
    expect((await c.send('GET', `/api/schoolpay/requests/${sent.id}`, undefined, other.cookie)).status).toBe(404)
    expect((await c.send('GET', `/api/schoolpay/requests/${sent.id}/proof`, undefined, other.cookie)).status).toBe(404)
    expect((await c.send('POST', `/api/schoolpay/requests/${sent.id}/approve`, {}, c.wali.cookie)).status).toBe(403)
  })
})
