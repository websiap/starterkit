// Which slides a screen shows now (docs/mizwala/SPEC.md, "Content"). Pure: from the slides of the snapshot, the
// mosque's date, weekday, and minute, and whether the screen is online. A slide that needs the internet (YouTube, a
// web page) is skipped offline. When an exclusive slide is due, only exclusive slides show.
export type SlideType = 'image' | 'video' | 'text' | 'youtube' | 'web' | 'quote' | 'finance' | 'kajian' | 'officers' | 'friday' | 'ramadhan' | 'qurban'
export type SlideSchedule = { from: string | null; until: string | null; days: number[]; start: string | null; end: string | null }
export type ScreenSlide = {
  id: number
  type: SlideType
  mediaId: string | null
  ref: number | null // the cash book of a finance slide, or the infaq book of a Ramadhan slide (optional)
  title: string
  body: string
  url: string
  durationS: number | null // null: a video plays to its end
  exclusive: boolean
  fullscreen: boolean
  schedule: SlideSchedule
}

export const SLIDE_TYPES: Record<SlideType, { label: string; online: boolean }> = {
  image: { label: 'Gambar', online: false },
  video: { label: 'Video', online: false },
  text: { label: 'Pengumuman (teks)', online: false },
  youtube: { label: 'YouTube (butuh internet)', online: true },
  web: { label: 'Halaman web (butuh internet)', online: true },
  quote: { label: 'Kutipan', online: false },
  finance: { label: 'Laporan kas', online: false },
  kajian: { label: 'Jadwal kajian', online: false },
  officers: { label: 'Petugas sholat hari ini', online: false },
  friday: { label: 'Petugas Jumat', online: false },
  ramadhan: { label: 'Ramadhan (petugas malam ini, infaq)', online: false },
  qurban: { label: 'Qurban', online: false },
}
export const ALWAYS: SlideSchedule = { from: null, until: null, days: [], start: null, end: null }
export const DEFAULT_DURATION_S = 10

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

/** Whether `schedule` covers this moment. Dates inclusive; a time window may cross midnight (22:00–04:00). */
export function scheduled(schedule: SlideSchedule, date: string, weekday: number, minute: number): boolean {
  if (schedule.from && date < schedule.from) return false
  if (schedule.until && date > schedule.until) return false
  if (schedule.days.length && !schedule.days.includes(weekday)) return false
  if (schedule.start && schedule.end) {
    const start = minutesOf(schedule.start), end = minutesOf(schedule.end)
    return start <= end ? minute >= start && minute < end : minute >= start || minute < end
  }
  return true
}

export function activeSlides(slides: ScreenSlide[], at: { date: string; weekday: number; minute: number; online: boolean }): ScreenSlide[] {
  const due = slides.filter(slide => (at.online || !SLIDE_TYPES[slide.type].online) && scheduled(slide.schedule, at.date, at.weekday, at.minute))
  const exclusive = due.filter(slide => slide.exclusive)
  return exclusive.length ? exclusive : due
}

/** The video id of a YouTube link, or null. */
export function youtubeId(url: string): string | null {
  const match = /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(url)
  return match ? match[1] : null
}
