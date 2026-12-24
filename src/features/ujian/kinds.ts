// The kind of institution (SPEC 4): it changes words and the defaults of new exams, nothing else. Pure: browser and
// server read it. Every word for a participant, group, subject, or teacher comes from `words`.

export type Kind = 'school' | 'course' | 'general'
export type Words = { participant: string; group: string; subject: string; teacher: string }

export const KINDS: Record<Kind, { label: string; hint: string; words: Words }> = {
  school: { label: 'Sekolah', hint: 'Ujian harian, tengah semester, dan akhir semester', words: { participant: 'Siswa', group: 'Kelas', subject: 'Mata pelajaran', teacher: 'Guru' } },
  course: { label: 'Bimbel', hint: 'Latihan dan tryout yang boleh diulang', words: { participant: 'Siswa', group: 'Kelompok', subject: 'Mata pelajaran', teacher: 'Tutor' } },
  general: { label: 'Umum', hint: 'Tes karyawan, seleksi, dan pelatihan', words: { participant: 'Peserta', group: 'Grup', subject: 'Materi', teacher: 'Penguji' } },
}
export const isKind = (value: unknown): value is Kind => typeof value === 'string' && Object.hasOwn(KINDS, value)
export const wordsOf = (kind: unknown): Words => KINDS[isKind(kind) ? kind : 'school'].words

/** SPEC 7: what an exam's owner sets. `results` (release, shows, pass, ranking) may change after publishing. */
export type ExamSettings = {
  minutes: number; least: number
  mixQuestions: boolean; mixOptions: boolean; all: boolean
  tries: number; partial: boolean
  pass: number | null; release: 'hand' | 'submit' | 'closed'; shows: 'score' | 'answers'; ranking: boolean
  watch: boolean; full: boolean; lock: number
}
export const RESULT_SETTINGS = ['pass', 'release', 'shows', 'ranking'] as const

export function newExamSettings(kind: unknown): ExamSettings {
  const course = kind === 'course'
  return {
    minutes: 90, least: 0, mixQuestions: true, mixOptions: true, all: false, tries: course ? 3 : 1, partial: true,
    pass: null, release: course ? 'submit' : 'hand', shows: course ? 'answers' : 'score', ranking: course,
    watch: true, full: true, lock: course ? 0 : 3,
  }
}
export const defaultEntry = (kind: unknown): 'registered' | 'open' => kind === 'general' ? 'open' : 'registered'

export const ZONES = { WIB: { zone: 'Asia/Jakarta', offset: 7, where: 'Jakarta, Sumatra, Jawa' }, WITA: { zone: 'Asia/Makassar', offset: 8, where: 'Makassar, Bali, Kalimantan Timur' }, WIT: { zone: 'Asia/Jayapura', offset: 9, where: 'Jayapura, Ambon' } } as const
export type ZoneName = keyof typeof ZONES
export const zoneOf = (name: unknown) => ZONES[typeof name === 'string' && Object.hasOwn(ZONES, name) ? name as ZoneName : 'WIB']
