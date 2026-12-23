import { describe, expect, it, vi } from 'vitest'
import { call } from '../../../tests/helpers'
import { addDays, nextDates, type EventRow, type LinkSettings } from './contract'
import { GREETINGS, TEMPLATES, compose } from './app/templates'
import { MONTH, TODAY, db, world } from './test-support'

describe('repeating events', () => {
  it('TC-21: lists the right next dates, also from the 31st', () => {
    const monthly = { date: '2026-01-31', repeat: 'monthly', until: null } as const
    expect(nextDates(monthly, '2026-01-01', 5)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'])
    expect(nextDates(monthly, '2028-02-01', 2)).toEqual(['2028-02-29', '2028-03-31'])
    expect(nextDates({ ...monthly, until: '2026-03-30' }, '2026-02-28', 5)).toEqual(['2026-02-28'])
    const weekly = { date: '2026-12-23', repeat: 'weekly', until: null } as const
    expect(nextDates(weekly, '2026-12-24', 3)).toEqual(['2026-12-30', '2027-01-06', '2027-01-13'])
    expect(nextDates(weekly, '2026-12-30', 1)).toEqual(['2026-12-30'])
    expect(nextDates(weekly, '2020-01-01', 1)).toEqual(['2026-12-23'])
    expect(nextDates({ date: '2026-12-23', repeat: 'none', until: null }, '2026-12-24', 3)).toEqual([])
  })
})

it('TC-21: an unpublished announcement is not on the link', async () => {
  const w = await world(), { token } = await w.ok<LinkSettings>('GET', '/link'), page = async () => (await call(`/w/${token}`)).text()
  const { id } = await w.ok<{ id: number }>('POST', '/announcements', { title: 'Kerja bakti RT', body: 'Hari *Minggu* <b>pagi</b>', published: false })
  expect(await page()).not.toContain('Kerja bakti RT')
  await w.ok('PUT', `/announcements/${id}`, { title: 'Kerja bakti RT', body: 'Hari *Minggu* <b>pagi</b>', published: true })
  expect(await page()).toContain('Hari <b>Minggu</b> &lt;b&gt;pagi&lt;/b&gt;')
  await w.ok('DELETE', `/announcements/${id}`)
  expect(await page()).not.toContain('Kerja bakti RT')
})

it('TC-18: the cached link data follows every change, and the date without a write', async () => {
  const w = await world(), { token } = await w.ok<LinkSettings>('GET', '/link'), read = async () => (await db().bukuwargaLinkPage(token))!
  expect(await read()).toMatchObject({ events: [], announcements: [], cash: { current: { month: MONTH, closing: 0 } } })
  await w.ok('POST', '/cash/opening', { date: TODAY, amount: 500_000, method: 'tunai' })
  expect((await read()).cash!.current.closing).toBe(500_000)
  for (const [title, by] of [['Rapat', 9], ['Senam', 1], ['Arisan', 0], ['Lomba', 3], ['Posyandu', 4], ['Pengajian', 2]] as const) await w.ok('POST', '/events', { title, date: addDays(TODAY, by), person: 'Bu Rahasia', repeat: title === 'Senam' ? 'weekly' : 'none' })
  await w.ok('POST', '/announcements', { title: 'Halo', body: 'Isi', published: true })
  expect((await read()).events.map(row => row.title)).toEqual(['Arisan', 'Senam', 'Pengajian', 'Lomba', 'Posyandu'])
  expect((await read()).announcements).toMatchObject([{ title: 'Halo' }])
  expect(JSON.stringify(await read())).not.toContain('Rahasia')
  vi.useFakeTimers({ now: Date.now() + 2 * 86_400_000, toFake: ['Date'] })
  try {
    // The next day's list, with nothing written: the one of today is over, the weekly one moved a week.
    expect((await read()).events.map(row => row.title)).toEqual(['Pengajian', 'Lomba', 'Posyandu', 'Senam', 'Rapat'])
  } finally { vi.useRealTimers() }
  expect((await w.ok<{ items: EventRow[] }>('GET', '/events')).items).toHaveLength(6)
})

it('refuses an event or announcement that is not complete', async () => {
  const w = await world(), event = { title: 'Rapat', date: TODAY, time: '19:30', repeat: 'none' }
  for (const bad of [{ title: ' ' }, { date: '2026-02-30' }, { time: '25:00' }, { repeat: 'daily' }, { repeat: 'weekly', until: addDays(TODAY, -1) }]) expect((await w.api('POST', '/events', { ...event, ...bad })).status).toBe(400)
  expect((await w.api('POST', '/announcements', { title: 'x', body: '' })).status).toBe(400)
  expect((await w.api('PUT', '/events/999', event)).status).toBe(404)
})

it('fills every template, and leaves out lines without an answer', () => {
  expect(TEMPLATES).toHaveLength(8)
  for (const template of TEMPLATES) for (const { id } of GREETINGS) {
    const values = Object.fromEntries(template.fields.map(field => [field.key, field.type === 'date' ? '2026-12-27' : field.type === 'time' ? '07:00' : `isi ${field.key}`]))
    const full = compose(template, values, id, 'RT 07')
    for (const field of template.fields) expect(full).toContain(field.type === 'date' ? 'Minggu, 27 Desember 2026' : field.type === 'time' ? '07.00' : `isi ${field.key}`)
    expect(full).not.toMatch(/[{}]/)
    expect(compose(template, {}, id, 'RT 07')).not.toMatch(/[{}]|:\n\n|undefined/)
  }
})
