import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { AuditRow, ImportIssue, PromotionPreview, PromotionResult, Student } from './contract'
import { school } from './test-support'

describe('students', () => {
  it('creates a student in a class, normalises the phone, and refuses a NIS in use', async () => {
    const s = await school()
    const rina = await s.add('1001', 'Rina')
    expect(rina).toMatchObject({ nis: '1001', className: '7A', grade: 7, status: 'aktif', guardianPhone: '6281234567890', archived: false })
    const duplicate = await s.send('POST', '/api/schoolpay/students', { nis: '1001', name: 'Lain' })
    expect(duplicate.status).toBe(400)
    expect(await duplicate.json()).toMatchObject({ errors: { nis: 'NIS sudah dipakai.' } })
    expect((await s.send('POST', '/api/schoolpay/students', { nis: '1002', name: 'X', gender: 'Z' })).status).toBe(400)
    expect((await s.send('POST', '/api/schoolpay/students', { nis: '1002', name: 'X', classId: 999 })).status).toBe(400)

    const moved = await s.json<Student>(s.send('PUT', `/api/schoolpay/students/${rina.id}`, { nis: '1001', name: 'Rina Putri', gender: 'P', classId: s.c7b.id }))
    expect(moved).toMatchObject({ name: 'Rina Putri', gender: 'P', className: '7B' })
    const none = await s.json<Student>(s.send('PUT', `/api/schoolpay/students/${rina.id}`, { nis: '1001', name: 'Rina Putri', classId: null }))
    expect(none.classId).toBeNull()
    expect((await s.send('PUT', '/api/schoolpay/students/999', { nis: '9', name: 'X' })).status).toBe(404)
  })

  it('searches by name or NIS and filters by class, status, year and archive', async () => {
    const s = await school()
    await s.add('1001', 'Rina')
    const budi = await s.add('1002', 'Budi', s.c7b.id)
    const cici = await s.add('2001', 'Cici', null)
    expect((await s.list('?q=100')).items.map(x => x.name)).toEqual(['Budi', 'Rina'])
    expect((await s.list('?q=cic')).items.map(x => x.name)).toEqual(['Cici'])
    expect((await s.list(`?kelas=${s.c7b.id}`)).items.map(x => x.name)).toEqual(['Budi'])
    expect((await s.list('?kelas=none')).items.map(x => x.name)).toEqual(['Cici'])

    await s.send('POST', `/api/schoolpay/students/${budi.id}/status`, { status: 'keluar' })
    expect((await s.list('?status=keluar')).items.map(x => x.name)).toEqual(['Budi'])
    await s.send('POST', `/api/schoolpay/students/${cici.id}/archive`, { archived: true })
    expect((await s.list()).items.map(x => x.name)).toEqual(['Budi', 'Rina'])
    expect((await s.list('?arsip=1')).items.map(x => x.name)).toEqual(['Cici'])

    const nextYear = await s.list(`?tahun=${s.next.id}`)
    expect(nextYear.yearId).toBe(s.next.id)
    expect(nextYear.items.every(x => x.classId === null)).toBe(true)
    expect((await s.send('GET', '/api/schoolpay/students?tahun=999')).status).toBe(404)

    const audit = await s.json<ListPage<AuditRow>>(s.send('GET', '/api/schoolpay/audit'))
    expect(audit.items.map(row => row.action)).toEqual(['Siswa diarsipkan', 'Siswa keluar'])
  })

  it('lists the students of the chosen year, and searches every year with semua=1', async () => {
    const s = await school()
    await s.add('1001', 'Rina')
    await s.add('1002', 'Budi', null)
    const past = await s.json<{ id: number; name: string }>(s.send('POST', '/api/schoolpay/years', { startYear: 2025 }))
    const c9a = await s.json<{ id: number }>(s.send('POST', `/api/schoolpay/classes?tahun=${past.id}`, { name: '9A', grade: 9 }))
    await s.send('POST', `/api/schoolpay/students/import?tahun=${past.id}`, { records: [{ nis: '0901', name: 'Dodi', className: '9A' }, { nis: '0902', name: 'Euis', className: '9A' }] })
    const graduates = (await s.list(`?tahun=${past.id}`)).items
    await s.send('POST', '/api/schoolpay/students/promotion', { fromClassId: c9a.id, studentIds: graduates.map(x => x.id), graduate: true })

    // The active year: its class members and active students still to be placed, not last year's graduates.
    expect((await s.list()).items.map(x => [x.name, x.className])).toEqual([['Budi', null], ['Rina', '7A']])
    expect((await s.list('?kelas=none')).items.map(x => x.name)).toEqual(['Budi'])
    // A past year: only its own students, none to be placed.
    expect((await s.list(`?tahun=${past.id}`)).items.map(x => [x.name, x.className, x.status])).toEqual([['Dodi', '9A', 'lulus'], ['Euis', '9A', 'lulus']])
    expect((await s.list(`?tahun=${past.id}&kelas=none`)).total).toBe(0)
    // The next year: active students not moved yet.
    expect((await s.list(`?tahun=${s.next.id}`)).items.map(x => x.name)).toEqual(['Budi', 'Rina'])

    // Searching: the chosen year by default; every year with semua=1, a graduate with their last class.
    expect((await s.list('?q=dodi')).total).toBe(0)
    expect((await s.list('?q=dodi&semua=1')).items).toMatchObject([{ name: 'Dodi', className: '9A', classYear: past.name, status: 'lulus' }])
    expect((await s.list('?q=rina&semua=1')).items).toMatchObject([{ name: 'Rina', className: '7A', classYear: s.year.name }])
  })

  it('lets a kasir read the list but not write, and refuses an unlinked member', async () => {
    const s = await school()
    const rina = await s.add('1001', 'Rina')
    const kasir = (await s.member('kasir1', true)).cookie
    const tamu = (await s.member('tamu')).cookie
    expect((await s.list('', kasir)).total).toBe(1)
    expect((await s.send('GET', '/api/schoolpay/students', undefined, tamu)).status).toBe(403)
    expect((await s.send('POST', '/api/schoolpay/students', { nis: '2', name: 'X' }, kasir)).status).toBe(403)
    expect((await s.send('PUT', `/api/schoolpay/students/${rina.id}`, { nis: '1001', name: 'X' }, kasir)).status).toBe(403)
    expect((await s.send('POST', `/api/schoolpay/students/${rina.id}/archive`, { archived: true }, kasir)).status).toBe(403)
    expect((await s.send('POST', '/api/schoolpay/students/import', { records: [] }, kasir)).status).toBe(403)
    expect((await s.send('GET', `/api/schoolpay/students/promotion?kelas=${s.c7a.id}`, undefined, kasir)).status).toBe(403)
  })
})

describe('paste import', () => {
  it('reports every bad cell, then saves every row or none in the active year', async () => {
    const s = await school()
    await s.add('1001', 'Rina')
    const records = [
      { nis: '2001', name: 'Andi', className: '7a', gender: 'Laki-laki', guardianName: 'Pak Andi', guardianPhone: '081234567890' },
      { nis: '1001', name: 'Dobel', className: '7A' },
      { nis: '2001', name: 'Andi lagi', className: '9Z' },
      { nis: '', name: '', className: '' },
    ]
    const preview = await s.json<{ issues: ImportIssue[] }>(s.send('POST', '/api/schoolpay/students/import/preview', { records }))
    expect(preview.issues).toEqual([
      { row: 1, field: 'nis', message: 'NIS sudah dipakai siswa lain.' },
      { row: 2, field: 'className', message: 'Kelas 9Z tidak ada di tahun ajaran 2026/2027.' },
      { row: 2, field: 'nis', message: 'NIS sama dengan baris 1.' },
      { row: 3, field: 'nis', message: 'NIS wajib diisi (paling banyak 30 karakter).' },
      { row: 3, field: 'name', message: 'Nama wajib diisi (paling banyak 120 karakter).' },
      { row: 3, field: 'className', message: 'Kelas wajib diisi.' },
    ])
    expect((await s.send('POST', '/api/schoolpay/students/import', { records })).status).toBe(400)
    expect((await s.list()).total).toBe(1)

    const good = [records[0], { nis: '2002', name: 'Bela', className: '7B' }]
    expect(await s.json(s.send('POST', '/api/schoolpay/students/import', { records: good }))).toEqual({ created: 2 })
    const andi = (await s.list('?q=Andi')).items[0]!
    expect(andi).toMatchObject({ className: '7A', gender: 'L', guardianName: 'Pak Andi', guardianPhone: '6281234567890' })
    expect((await s.json<ListPage<AuditRow>>(s.send('GET', '/api/schoolpay/audit'))).items[0]).toMatchObject({ action: 'Siswa diimpor', detail: { jumlah: 2 } })
  })
})

describe('year-end move', () => {
  it('moves picked students to a class of the next year, once, and graduates others', async () => {
    const s = await school()
    const rina = await s.add('1001', 'Rina')
    const budi = await s.add('1002', 'Budi')
    const cici = await s.add('1003', 'Cici')
    const dodi = await s.add('1004', 'Dodi', s.c7b.id)
    await s.send('POST', `/api/schoolpay/students/${cici.id}/status`, { status: 'keluar' })

    const preview = await s.json<PromotionPreview>(s.send('GET', `/api/schoolpay/students/promotion?kelas=${s.c7a.id}`))
    expect(preview).toMatchObject({ fromYear: '2026/2027', toYear: { id: s.next.id, name: '2027/2028' }, targets: [{ id: s.c8a.id, name: '8A' }] })
    expect(preview.students.map(x => x.name)).toEqual(['Budi', 'Rina'])

    expect((await s.send('POST', '/api/schoolpay/students/promotion', { fromClassId: s.c7a.id, studentIds: [rina.id], toClassId: s.c7b.id })).status).toBe(400)
    const moved = await s.json<PromotionResult>(s.send('POST', '/api/schoolpay/students/promotion', { fromClassId: s.c7a.id, studentIds: [rina.id, cici.id, dodi.id], toClassId: s.c8a.id }))
    expect(moved).toEqual({ moved: 1, graduated: 0, skipped: [{ name: 'Cici', message: 'Bukan siswa aktif kelas 7A.' }, { name: 'Dodi', message: 'Bukan siswa aktif kelas 7A.' }] })
    const again = await s.json<PromotionResult>(s.send('POST', '/api/schoolpay/students/promotion', { fromClassId: s.c7a.id, studentIds: [rina.id], toClassId: s.c8a.id }))
    expect(again.skipped).toEqual([{ name: 'Rina', message: 'Sudah di kelas 8A tahun ajaran 2027/2028.' }])
    expect((await s.list(`?tahun=${s.next.id}&kelas=${s.c8a.id}`)).items.map(x => x.name)).toEqual(['Rina'])
    expect((await s.list()).items.find(x => x.id === rina.id)!.className).toBe('7A')

    const graduated = await s.json<PromotionResult>(s.send('POST', '/api/schoolpay/students/promotion', { fromClassId: s.c7a.id, studentIds: [budi.id], graduate: true }))
    expect(graduated).toMatchObject({ moved: 0, graduated: 1 })
    expect((await s.list('?status=lulus')).items.map(x => x.name)).toEqual(['Budi'])
    const actions = (await s.json<ListPage<AuditRow>>(s.send('GET', '/api/schoolpay/audit'))).items.map(row => row.action)
    expect(actions.slice(0, 2)).toEqual(['Siswa lulus', 'Pindah tahun ajaran'])
  })

  it('has no targets when the next year does not exist', async () => {
    const s = await school()
    const c8a = s.c8a
    const preview = await s.json<PromotionPreview>(s.send('GET', `/api/schoolpay/students/promotion?kelas=${c8a.id}`))
    expect(preview).toMatchObject({ fromYear: '2027/2028', toYear: null, targets: [] })
  })
})
