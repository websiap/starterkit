import { describe, expect, it } from 'vitest'
import { ALWAYS, activeSlides, scheduled, youtubeId, type ScreenSlide } from './lib/slides'

const slide = (id: number, patch: Partial<ScreenSlide> = {}): ScreenSlide => ({
  id, type: 'text', mediaId: null, ref: null, title: `S${id}`, body: '', url: '', durationS: 10, exclusive: false, fullscreen: false, schedule: ALWAYS, ...patch,
})
const SATURDAY = { date: '2026-12-12', weekday: 6, minute: 9 * 60, online: true }

describe('slide schedule', () => {
  it('checks dates (inclusive), weekdays, and time windows, also across midnight', () => {
    const s = (patch: object) => ({ ...ALWAYS, ...patch })
    expect(scheduled(s({ from: '2026-12-12', until: '2026-12-12' }), '2026-12-12', 6, 0)).toBe(true)
    expect(scheduled(s({ from: '2026-12-13' }), '2026-12-12', 6, 0)).toBe(false)
    expect(scheduled(s({ until: '2026-12-11' }), '2026-12-12', 6, 0)).toBe(false)
    expect(scheduled(s({ days: [5] }), '2026-12-12', 6, 0)).toBe(false)
    expect(scheduled(s({ start: '08:00', end: '10:00' }), '2026-12-12', 6, 10 * 60)).toBe(false)
    expect(scheduled(s({ start: '08:00', end: '10:00' }), '2026-12-12', 6, 8 * 60)).toBe(true)
    expect([23 * 60, 2 * 60, 12 * 60].map(m => scheduled(s({ start: '22:00', end: '04:00' }), '2026-12-12', 6, m))).toEqual([true, true, false])
  })

  it('skips online-only slides offline, and shows only exclusive slides while one is due', () => {
    const slides = [slide(1), slide(2, { type: 'youtube', url: 'https://youtu.be/dQw4w9WgXcQ' }), slide(3, { exclusive: true, schedule: { ...ALWAYS, days: [5] } })]
    expect(activeSlides(slides, SATURDAY).map(s => s.id)).toEqual([1, 2])
    expect(activeSlides(slides, { ...SATURDAY, online: false }).map(s => s.id)).toEqual([1])
    expect(activeSlides(slides, { ...SATURDAY, weekday: 5 }).map(s => s.id)).toEqual([3])
  })

  it('reads YouTube links', () => {
    expect(['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/watch?list=x&v=dQw4w9WgXcQ', 'https://youtube.com/shorts/dQw4w9WgXcQ'].map(youtubeId))
      .toEqual(Array(4).fill('dQw4w9WgXcQ'))
    expect(youtubeId('http://youtu.be/dQw4w9WgXcQ')).toBeNull()
    expect(youtubeId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull()
  })
})
