import { beforeEach, describe, expect, it } from 'vitest'
import type { AttendeeDetail, CheckinList, EventDetail, OrderDetail, PublicOrder, ScanResult, TicketCategory, TicketType } from './contract'
import { checkAnswers, isVisible, type Question } from './answers'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const q = (over: Partial<Question>): Question => ({ id: 1, applies_to: 'order', ticket_type_ids: null, type: 'text', title: 'T', description: '', options: [], required: false,
  hidden_at_checkout: false, parent_id: null, show_when: [], blocking_values: [], blocking_message: '', sort: 0, ...over })

describe('answers', () => {
  const size = q({ id: 1, type: 'select', title: 'Ukuran', options: ['S', 'M', 'L'], required: true })
  const diet = q({ id: 2, type: 'radio', title: 'Vegetarian?', options: ['Ya', 'Tidak'] })
  const which = q({ id: 3, type: 'text', title: 'Jenis', required: true, parent_id: 2, show_when: ['Ya'] })
  const adult = q({ id: 4, type: 'checkbox', title: 'Di bawah 17 tahun', blocking_values: ['Ya'], blocking_message: 'Khusus dewasa.' })
  const staff = q({ id: 5, type: 'text', title: 'Meja', hidden_at_checkout: true, required: true })
  const topics = q({ id: 6, type: 'multi_select', title: 'Topik', options: ['A', 'B', 'C'] })
  const all = [size, diet, which, adult, staff, topics]

  it('shows follow-ups only for the answers they wait for', () => {
    const byId = new Map(all.map((x) => [x.id, x]))
    expect(isVisible(which, byId, { 2: 'Tidak' })).toBe(false)
    expect(isVisible(which, byId, { 2: 'Ya' })).toBe(true)
  })

  it('checks required answers, options, eligibility, and leaves staff questions to staff', () => {
    expect(checkAnswers(all, {})).toBe('“Ukuran” wajib diisi.')
    expect(checkAnswers(all, { 1: 'XL' })).toBe('“Ukuran”: pilih dari pilihan yang ada.')
    expect(checkAnswers(all, { 1: 'M', 2: 'Ya' }, { label: 'Peserta 2: ' })).toBe('Peserta 2: “Jenis” wajib diisi.')
    expect(checkAnswers(all, { 1: 'M', 4: 'Ya' })).toBe('Khusus dewasa.')
    expect(checkAnswers(all, { 1: 'M', 2: 'Tidak', 3: 'ignored', 6: ['A', 'C'], 5: 'staff only' })).toEqual([
      { question_id: 1, value: 'M' }, { question_id: 2, value: 'Tidak' }, { question_id: 6, value: '["A","C"]' }])
    expect(checkAnswers(all, { 6: ['A', 'Z'], 1: 'S' })).toBe('“Topik”: pilih dari pilihan yang ada.')
    expect(checkAnswers(all, { 5: 'Meja 3', 4: 'Ya' }, { staff: true })).toEqual([{ question_id: 4, value: 'Ya' }, { question_id: 5, value: 'Meja 3' }])
  })
})

const TICKET = { description: '', kind: 'ticket', price_type: 'free', price: 0, min_donation: 0, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 5, sale_starts_at: null, sale_ends_at: null, highlight_note: '', tiers: [] }

async function setUp() {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title: 'Workshop', kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  const [category] = await (await call(`/api/acara/${event.id}/tiket`, { cookie: admin })).json<TicketCategory[]>()
  const save = async (name: string) => (await call(`/api/admin/acara/${event.id}/tiket`, { method: 'POST', cookie: admin, body: { ...TICKET, category_id: category!.id, name, quantity: 20 } })).json<TicketType>()
  const umum = await save('Umum')
  const pelajar = await save('Pelajar')
  await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  const question = async (body: Record<string, unknown>) => {
    const response = await call(`/api/admin/acara/${event.id}/pertanyaan`, { method: 'POST', cookie: admin, body: { description: '', options: [], ticket_type_ids: null, parent_id: null, show_when: [], blocking_values: [], blocking_message: '', ...body } })
    expect(response.status).toBe(201)
    return response.json<Question>()
  }
  const company = await question({ applies_to: 'order', type: 'select', title: 'Sumber info', options: ['Instagram', 'Teman', 'Lainnya'], required: true })
  const other = await question({ applies_to: 'order', type: 'text', title: 'Sebutkan', required: true, parent_id: company.id, show_when: ['Lainnya'] })
  const minor = await question({ applies_to: 'order', type: 'checkbox', title: 'Saya di bawah 17 tahun', blocking_values: ['Ya'], blocking_message: 'Acara ini khusus 17 tahun ke atas.' })
  const school = await question({ applies_to: 'attendee', type: 'text', title: 'Asal sekolah', required: true, ticket_type_ids: [pelajar.id] })
  const table = await question({ applies_to: 'attendee', type: 'text', title: 'Nomor meja', hidden_at_checkout: true })
  return { event, umum, pelajar, company, other, minor, school, table }
}

async function reserve(slug: string, dateId: number, items: { ticket_type_id: number; quantity: number }[]) {
  return (await call(`/api/publik/acara/${slug}/pesan`, { method: 'POST', body: { date_id: dateId, items } })).json<{ code: string; token: string }>()
}
const details = (code: string, token: string, body: Record<string, unknown>) => call(`/api/publik/pesanan/${code}/data?t=${token}`, { method: 'PUT', body: { name: 'Budi', email: 'budi@example.com', phone: '081234567890', ...body } })
const person = (name: string, answers: Record<string, unknown> = {}) => ({ name, email: '', phone: '', answers })

describe('pertanyaan pendaftaran', () => {
  it('asks the questions at checkout and keeps the answers on the order', async () => {
    const { event, umum, pelajar, company, other, minor, school, table } = await setUp()
    const { code, token } = await reserve(event.slug, event.single_date!.id, [{ ticket_type_id: umum.id, quantity: 1 }, { ticket_type_id: pelajar.id, quantity: 1 }])
    const order = await (await call(`/api/publik/pesanan/${code}?t=${token}`)).json<PublicOrder>()
    expect(order.questions.map((x) => x.title)).toEqual(['Sumber info', 'Sebutkan', 'Saya di bawah 17 tahun', 'Asal sekolah'])
    expect(order.slots.map((s) => s.ticket_type_id)).toEqual([umum.id, pelajar.id])

    const bad = async (body: Record<string, unknown>) => (await (await details(code, token, body)).json<{ error: string }>()).error
    expect(await bad({ attendees: [person('Budi'), person('Ani')] })).toBe('“Sumber info” wajib diisi.')
    expect(await bad({ answers: { [company.id]: 'Lainnya' }, attendees: [person('Budi'), person('Ani')] })).toBe('“Sebutkan” wajib diisi.')
    expect(await bad({ answers: { [company.id]: 'Teman', [minor.id]: 'Ya' }, attendees: [person('Budi'), person('Ani')] })).toBe('Acara ini khusus 17 tahun ke atas.')
    expect(await bad({ answers: { [company.id]: 'Teman' }, attendees: [person('Budi'), person('Ani')] })).toBe('Peserta 2: “Asal sekolah” wajib diisi.')
    const done = await details(code, token, { answers: { [company.id]: 'Lainnya', [other.id]: 'Poster' }, attendees: [person('Budi', { [table.id]: 'sneaky' }), person('Ani', { [school.id]: 'SMA 1' })] })
    expect(done.status).toBe(200)

    const orderId = (await (await call(`/api/acara/${event.id}/pesanan?q=${code}`, { cookie: admin })).json<{ items: { id: number }[] }>()).items[0]!.id
    const detail = await (await call(`/api/acara/${event.id}/pesanan/${orderId}`, { cookie: admin })).json<OrderDetail>()
    expect(detail.answers.map((a) => [a.title, a.value])).toEqual([['Sumber info', 'Lainnya'], ['Sebutkan', 'Poster']])
    const ani = detail.attendees.find((a) => a.name === 'Ani')!
    const budi = detail.attendees.find((a) => a.name === 'Budi')!
    expect(detail.attendee_answers[ani.id]!.map((a) => a.value)).toEqual(['SMA 1'])
    expect(detail.attendee_answers[budi.id]).toBeUndefined()

    // Staff fill the question hidden at checkout.
    expect((await call(`/api/admin/acara/${event.id}/peserta/${budi.id}/jawaban`, { method: 'PUT', cookie: admin, body: { answers: { [table.id]: 'Meja 4' } } })).status).toBe(200)
    expect((await call(`/api/admin/acara/${event.id}/peserta/${budi.id}/jawaban`, { method: 'PUT', cookie: admin, body: { answers: { [table.id]: 'Meja 4', [school.id]: 'ignored: not for this ticket' } } })).status).toBe(200)
    const attendee = await (await call(`/api/acara/${event.id}/peserta/${budi.id}`, { cookie: admin })).json<AttendeeDetail>()
    expect(attendee.answers).toEqual([{ question_id: table.id, title: 'Nomor meja', value: 'Meja 4', raw: 'Meja 4', hidden_at_checkout: true }])
    expect((await call(`/api/admin/acara/${event.id}/pesanan/${orderId}/jawaban`, { method: 'PUT', cookie: admin, body: { answers: { [company.id]: 'Teman' } } })).status).toBe(200)
    expect((await (await call(`/api/acara/${event.id}/pesanan/${orderId}`, { cookie: admin })).json<OrderDetail>()).answers.map((a) => a.value)).toEqual(['Teman'])

    const orders = (await (await call(`/api/acara/${event.id}/pesanan/ekspor`, { cookie: admin })).text()).split('\r\n')
    expect(orders[0]).toContain(',Sumber info,Sebutkan,Saya di bawah 17 tahun')
    expect(orders[1]).toMatch(/,Teman,,$/)
    const attendees = (await (await call(`/api/acara/${event.id}/peserta/ekspor`, { cookie: admin })).text()).split('\r\n')
    expect(attendees[0]).toMatch(/,Asal sekolah,Nomor meja$/)

    // Check-in staff without an account see answers only when the list allows it.
    const [list] = await (await call(`/api/acara/${event.id}/checkin`, { cookie: admin })).json<CheckinList[]>()
    const session = await (await call(`/api/publik/checkin/${list!.code}/masuk`, { method: 'POST', body: { code: list!.access_code, name: 'Rina' } })).json<{ token: string }>()
    const ticket = (await (await call(`/api/publik/pesanan/${code}?t=${token}`)).json<PublicOrder>()).attendees.find((a) => a.name === 'Budi')!.code
    const scan = async () => (await call(`/api/publik/checkin/${list!.code}/pindai`, { method: 'POST', body: { code: ticket }, headers: { 'X-Checkin-Token': session.token } })).json<ScanResult>()
    expect((await scan()).attendee?.answers).toBeUndefined()
    await call(`/api/admin/acara/${event.id}/checkin/${list!.id}`, { method: 'PUT', cookie: admin, body: { name: list!.name, description: '', ticket_type_ids: null, date_id: null, opens_at: null, closes_at: null, show_order: true, show_notes: false, show_answers: true } })
    expect((await scan()).attendee?.answers).toEqual([{ title: 'Sumber info', value: 'Teman' }, { title: 'Nomor meja', value: 'Meja 4' }])
  })

  it('uses the buyer for every ticket when asked, and copies questions with the event', async () => {
    const { event, umum, company, other } = await setUp()
    await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { settings: { ...event.settings, attendee_details: 'buyer' } } })
    const { code, token } = await reserve(event.slug, event.single_date!.id, [{ ticket_type_id: umum.id, quantity: 2 }])
    expect((await (await call(`/api/publik/pesanan/${code}?t=${token}`)).json<PublicOrder>()).attendee_details).toBe('buyer')
    const done = await details(code, token, { answers: { [company.id]: 'Teman' }, attendees: [person('X'), person('Y')] })
    expect((await done.json<PublicOrder>()).attendees.map((a) => a.name)).toEqual(['Budi', 'Budi'])

    const copy = await (await call(`/api/admin/acara/${event.id}/duplikat`, { method: 'POST', cookie: admin })).json<EventDetail>()
    const copied = await (await call(`/api/acara/${copy.id}/pertanyaan`, { cookie: admin })).json<Question[]>()
    expect(copied.map((x) => x.title)).toEqual(['Sumber info', 'Sebutkan', 'Saya di bawah 17 tahun', 'Asal sekolah', 'Nomor meja'])
    const copiedParent = copied.find((x) => x.title === 'Sumber info')!
    expect(copied.find((x) => x.title === 'Sebutkan')!.parent_id).toBe(copiedParent.id)
    expect(copiedParent.id).not.toBe(other.parent_id)
    expect(copied.find((x) => x.title === 'Asal sekolah')!.ticket_type_ids).toHaveLength(1)
  })

  it('validates questions, orders them, and deletes follow-ups with their parent', async () => {
    const { event, company, other, minor, school, table } = await setUp()
    const post = (body: Record<string, unknown>) => call(`/api/admin/acara/${event.id}/pertanyaan`, { method: 'POST', cookie: admin, body: { applies_to: 'order', type: 'text', title: 'X', ...body } })
    expect((await post({ title: '' })).status).toBe(400)
    expect((await post({ type: 'select', options: [] })).status).toBe(400)
    expect((await post({ parent_id: company.id, show_when: ['Bukan pilihan'] })).status).toBe(400)
    expect((await post({ applies_to: 'attendee', parent_id: company.id, show_when: ['Teman'] })).status).toBe(400)
    expect((await post({ parent_id: other.id, show_when: ['x'] })).status).toBe(400)
    expect((await post({ type: 'radio', options: ['A'], blocking_values: ['B'] })).status).toBe(400)

    expect((await call(`/api/admin/acara/${event.id}/pertanyaan/urutan`, { method: 'POST', cookie: admin, body: { ids: [minor.id, other.id, company.id] } })).status).toBe(200)
    expect((await call(`/api/admin/acara/${event.id}/pertanyaan/urutan`, { method: 'POST', cookie: admin, body: { ids: [minor.id, school.id] } })).status).toBe(400)
    const copy = await (await call(`/api/admin/acara/${event.id}/pertanyaan/${table.id}/duplikat`, { method: 'POST', cookie: admin })).json<Question>()
    expect(copy.title).toBe('Nomor meja (salinan)')

    await call(`/api/admin/acara/${event.id}/pertanyaan/${company.id}`, { method: 'DELETE', cookie: admin })
    const left = await (await call(`/api/acara/${event.id}/pertanyaan`, { cookie: admin })).json<Question[]>()
    expect(left.map((x) => x.title)).toEqual(['Saya di bawah 17 tahun', 'Asal sekolah', 'Nomor meja', 'Nomor meja (salinan)'])
  })
})
