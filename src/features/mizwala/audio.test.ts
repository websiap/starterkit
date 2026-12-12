import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf, ORIGIN } from '../../../tests/helpers'
import { parseAudioSchedule, parseMediaStart, type AudioScheduleInput, type AudioSettings, type MediaList, type Snapshot } from './contract'
import { adzanSeconds, audioAt, audioMediaIds, duration, scheduleWindows, type AudioDay, type AudioSchedule, type ScreenAudio } from './lib/audio'
import { DEFAULT_PHASES, phaseAt } from './lib/phases'
import type { DayTimes } from './lib/prayer'

// Jakarta, 12 December 2026 (see phases.test.ts): Subuh 04:09, Maghrib 18:03.
const TIMES: DayTimes = { imsak: 239, subuh: 249, terbit: 330, dzuhur: 709, ashar: 916, maghrib: 1083, isya: 1159 }
const at = (hhmm: string, seconds = 0) => { const [h, m] = hhmm.split(':').map(Number); return h * 3600 + m * 60 + seconds }
const A = 'a'.repeat(24), B = 'b'.repeat(24), C = 'c'.repeat(24), LONG = 'd'.repeat(24)
const durations = { [A]: 60, [B]: 90, [LONG]: 6000 }
const day: AudioDay = { times: TIMES, weekday: 6, friday: false, phases: DEFAULT_PHASES, durations }
const schedule = (patch: Partial<AudioSchedule>): AudioSchedule => ({ id: 1, name: 'Murottal', mode: 'before', prayers: ['maghrib'], atMin: null, offsetMin: 0, days: [], items: [A, B], catchUp: true, ...patch })
const audio = (...schedules: AudioSchedule[]): ScreenAudio => ({ schedules, adzan: { subuh: null, other: null } })

describe('audio schedule rules', () => {
  it('ends a playlist just before adzan and finds the file and second within it', () => {
    expect(scheduleWindows(schedule({}), day)).toEqual([[at('18:03') - 150, at('18:03')]])
    expect(audioAt(audio(schedule({})), { ...day, seconds: at('18:00', 30) })).toEqual({ windowKey: `1@${at('18:00', 30)}`, itemKey: `1@${at('18:00', 30)}#0`, mediaId: A, offset: 0, late: 0, catchUp: true })
    expect(audioAt(audio(schedule({})), { ...day, seconds: at('18:01', 40) })).toMatchObject({ mediaId: B, offset: 10, late: 70 })
    expect(audioAt(audio(schedule({})), { ...day, seconds: at('18:03') })).toBeNull()
    expect(scheduleWindows(schedule({ offsetMin: 2 }), day)).toEqual([[at('18:01') - 150, at('18:01')]])
  })

  it('starts after sholat ends, which follows the adzan file when there is one', () => {
    // 18:03 + adzan 4 + iqomah 5 + sholat 10 = 18:22.
    expect(scheduleWindows(schedule({ mode: 'after', offsetMin: 3 }), day)).toEqual([[at('18:25'), at('18:25') + 150]])
    const withAdzan = { ...day, phases: { ...DEFAULT_PHASES, adzanSec: { maghrib: 130 } } }
    expect(scheduleWindows(schedule({ mode: 'after' }), withAdzan)[0][0]).toBe(at('18:03') + 130 + 300 + 600)
  })

  it('plays fixed-time playlists on their days only, cut at midnight', () => {
    expect(scheduleWindows(schedule({ mode: 'fixed', prayers: [], atMin: 5 * 60 + 30, days: [0] }), day)).toEqual([])
    expect(scheduleWindows(schedule({ mode: 'fixed', prayers: [], atMin: 5 * 60 + 30, days: [6] }), day)).toEqual([[at('05:30'), at('05:32', 30)]])
    expect(scheduleWindows(schedule({ mode: 'fixed', prayers: [], atMin: 23 * 60 + 59 }), day)).toEqual([[at('23:59'), 86_400]])
  })

  it('measures a window cut at midnight from where it would have started', () => {
    const long = schedule({ prayers: ['subuh'], items: [LONG, LONG, LONG] }) // 5 hours, ending at 04:09
    expect(audioAt(audio(long), { ...day, seconds: 0 })).toMatchObject({ mediaId: LONG, offset: 18_000 - at('04:09'), late: 18_000 - at('04:09') })
  })

  it('skips a playlist with a file of unknown length, and lets the upper playlist win', () => {
    expect(scheduleWindows(schedule({ items: [A, C] }), day)).toEqual([])
    const second = schedule({ id: 2, items: [B] })
    expect(audioAt(audio(schedule({}), second), { ...day, seconds: at('18:02') })?.windowKey.startsWith('1@')).toBe(true)
    expect(audioAt(audio(second, schedule({})), { ...day, seconds: at('18:02') })?.windowKey.startsWith('2@')).toBe(true)
  })

  it('makes the adzan phase as long as its file, plus a tail', () => {
    expect(adzanSeconds({ subuh: A, other: C }, { [A]: 175.4 })).toEqual({ subuh: 186 })
    const phases = { ...DEFAULT_PHASES, adzanSec: { maghrib: 130 } }
    expect(phaseAt(TIMES, at('18:05', 9), false, phases).id).toBe('adzan')
    expect(phaseAt(TIMES, at('18:05', 10), false, phases)).toEqual({ id: 'iqomah', prayer: 'maghrib', endsIn: 300 })
    expect(audioMediaIds({ schedules: [schedule({})], adzan: { subuh: C, other: null } })).toEqual([A, B, C])
    expect([duration(65), duration(3725.4)]).toEqual(['1:05', '1:02:05'])
  })

  it('parses a playlist from the form', () => {
    const base: AudioScheduleInput = { name: '  Tarhim ', mode: 'fixed', prayers: ['subuh'], atMin: 270, offsetMin: 5, days: [3, 1, 3], items: [A], catchUp: false, enabled: true }
    expect(parseAudioSchedule(base)).toEqual({ ...base, name: 'Tarhim', prayers: [], offsetMin: 0, days: [1, 3] })
    expect(parseAudioSchedule({ ...base, mode: 'before', prayers: [] })).toBe('Pilih minimal satu sholat.')
    expect(parseAudioSchedule({ ...base, mode: 'before', prayers: ['isya', 'subuh'] })).toMatchObject({ prayers: ['subuh', 'isya'], atMin: null, offsetMin: 5 })
    expect(parseAudioSchedule({ ...base, atMin: 1440 })).toBe('Isi jam mulai.')
    expect(parseAudioSchedule({ ...base, items: [] })).toBe('Tambahkan minimal satu file audio.')
    expect(parseMediaStart({ name: 'a.mp3', mime: 'audio/mpeg', size: 10, durationS: 61.23456 })).toMatchObject({ durationS: 61.235 })
    expect(parseMediaStart({ name: 'a.jpg', mime: 'image/jpeg', size: 10, durationS: 5 })).toMatchObject({ durationS: null })
    // macOS calls M4A audio/x-m4a; a browser that gives no type falls back to the extension.
    expect(parseMediaStart({ name: 'adzan.m4a', mime: 'audio/x-m4a', size: 10 })).toMatchObject({ mime: 'audio/mp4', kind: 'audio' })
    expect(parseMediaStart({ name: 'adzan.MP3', mime: '', size: 10 })).toMatchObject({ mime: 'audio/mpeg', kind: 'audio' })
    expect(parseMediaStart({ name: 'x.wav', mime: 'audio/wav', size: 10 })).toBe('Jenis file tidak didukung. Pakai JPG, PNG, WebP, MP4, MP3, M4A.')
  })
})

async function upload(cookie: string, mime: string, name: string, durationS?: number) {
  const data = Uint8Array.from({ length: 64 }, (_, i) => i)
  const start = await call('/api/admin/mizwala/media', { method: 'POST', cookie, body: { name, mime, size: data.length, durationS } })
  const { id } = await start.json<{ id: string }>()
  const form = new FormData()
  form.set('part', '1')
  form.set('file', new File([data], 'part.bin'))
  const sent = await exports.default.fetch(new Request(`${ORIGIN}/api/admin/mizwala/media/${id}/parts`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
  const done = await call(`/api/admin/mizwala/media/${id}/complete`, { method: 'POST', cookie, body: { parts: [await sent.json()] } })
  expect(done.status).toBe(200)
  return id
}

describe('audio settings', () => {
  it('keeps playlists and adzan files, puts them in the snapshot, and guards the files in use', async () => {
    const { cookie } = await bootstrapAdmin()
    const murottal = await upload(cookie, 'audio/mpeg', 'murottal.mp3', 300.5)
    const adzan = await upload(cookie, 'audio/mp4', 'adzan.m4a', 180)
    const unknown = await upload(cookie, 'audio/mpeg', 'tanpa-durasi.mp3')
    const image = await upload(cookie, 'image/jpeg', 'poster.jpg', 9)
    const media = (await (await call('/api/admin/mizwala/media', { cookie })).json<MediaList>()).media
    expect(Object.fromEntries(media.map(m => [m.name, m.durationS]))).toEqual({ 'murottal.mp3': 300.5, 'adzan.m4a': 180, 'tanpa-durasi.mp3': null, 'poster.jpg': null })

    const input: AudioScheduleInput = { name: 'Murottal Subuh', mode: 'before', prayers: ['subuh'], atMin: null, offsetMin: 0, days: [], items: [murottal], catchUp: true, enabled: true }
    const add = (body: AudioScheduleInput) => call('/api/admin/mizwala/audio/schedules', { method: 'POST', cookie, body })
    expect(await (await add({ ...input, items: [image] })).json()).toEqual({ error: 'File audio tidak ditemukan atau belum selesai diunggah.' })
    expect(await (await add({ ...input, items: [unknown] })).json()).toEqual({ error: 'Durasi "tanpa-durasi.mp3" tidak diketahui. Unggah ulang file ini.' })
    expect(await (await add({ ...input, items: Array(48).fill(murottal) })).json()).toEqual({ error: 'Jadwal terlalu panjang (4:00:24). Paling lama 4:00:00.' })
    const added = await add({ ...input, items: [murottal, murottal] })
    expect(added.status).toBe(201)
    const { schedules } = await added.json<AudioSettings>()
    expect(schedules).toMatchObject([{ name: 'Murottal Subuh', items: [murottal, murottal], itemNames: ['murottal.mp3', 'murottal.mp3'], totalS: 601, enabled: true }])
    expect((await add({ ...input, name: 'Nonaktif', mode: 'fixed', atMin: 300, enabled: false })).status).toBe(201)

    expect((await call('/api/admin/mizwala/audio/adzan', { method: 'PUT', cookie, body: { subuh: image, other: null } })).status).toBe(400)
    expect((await call('/api/admin/mizwala/audio/adzan', { method: 'PUT', cookie, body: { subuh: null, other: adzan } })).status).toBe(200)

    const pair = await call('/api/tv/pair', { method: 'POST', body: {} })
    const { code } = await pair.json<{ code: string }>()
    await call('/api/admin/mizwala/screens', { method: 'POST', cookie, body: { code, name: 'TV' } })
    const snapshot = await (await call('/api/tv/snapshot', { cookie: cookieOf(pair) })).json<Snapshot>()
    expect(snapshot.audio).toEqual({ adzan: { subuh: null, other: adzan }, schedules: [{ id: schedules[0].id, name: 'Murottal Subuh', mode: 'before', prayers: ['subuh'], atMin: null, offsetMin: 0, days: [], items: [murottal, murottal], catchUp: true }] })
    expect(snapshot.media.map(m => [m.id, m.durationS]).sort()).toEqual([[adzan, 180], [murottal, 300.5]].sort())

    expect(await (await call(`/api/admin/mizwala/media/${murottal}`, { method: 'DELETE', cookie })).json()).toEqual({ error: 'Media ini dipakai di menu Audio (adzan atau jadwal audio). Ganti di sana dulu.' })
    expect((await call('/api/admin/mizwala/media', { cookie }).then(r => r.json<MediaList>())).media.find(m => m.id === murottal)?.slides).toBe(2)
    for (const row of (await (await call('/api/admin/mizwala/audio', { cookie })).json<AudioSettings>()).schedules) {
      expect((await call(`/api/admin/mizwala/audio/schedules/${row.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    }
    expect((await call(`/api/admin/mizwala/media/${murottal}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call('/api/admin/mizwala/audio/schedules/999', { method: 'PATCH', cookie, body: input })).status).toBe(400) // the file is gone
    expect((await call('/api/admin/mizwala/audio/stop', { method: 'POST', cookie })).status).toBe(200)
  })
})
