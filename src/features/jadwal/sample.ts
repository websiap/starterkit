// Sample schools, one for each kind of school (SPEC 4). All names are invented. Each has a complete division of tasks
// and fits without conflicts or empty periods for its classes; the tests make a timetable of every one.
import { daysOf, type Plan } from './bells'
import type { SampleId } from './contract'
import type { Mark, SchoolRule } from './rules'
import type { Data } from './store'

type LessonMore = { across?: boolean; note?: string; /** Rooms that the lesson takes all at once. */ all?: string[]; /** Day and period per block. */ fixed?: [number, number][] }
type Sample = {
  bells: Record<string, Partial<Plan> & Pick<Plan, 'counts' | 'breaks'>>
  sites?: string[]
  /** Name, how many lessons at once, and the site. */
  rooms: [name: string, capacity: number, site?: string][]
  /** The rooms are those that its lessons may use. */
  subjects: [name: string, code: string, more?: { teaching?: 'class_teacher' | 'none'; rooms?: string[] }][]
  /** `teacher` is the class teacher. */
  classes: [name: string, level: string, bell: string, more?: { teacher?: string; site?: string }][]
  teachers: [name: string, code: string, more?: { times?: Mark[]; load?: number; maxPerDay?: number }][]
  /** Subject; teachers joined by +, '*' for the class teacher; classes with commas in between, + for classes together. */
  lessons: [subject: string, teachers: string, classes: string, blocks: number[], more?: LessonMore][]
  rules?: (Partial<Pick<SchoolRule, 'classes' | 'teachers' | 'edge' | 'n'>> & { kind: SchoolRule['kind']; strict: boolean; subjects?: string[] })[]
}

const pause = (after: number, minutes = 20, label = 'Istirahat') => ({ after, minutes, label })
const off = (...days: number[]): Mark[] => days.map(day => ({ day, start: 0, end: 1440, mark: 'no' }))
const from = (time: number, days = [1, 2, 3, 4, 5, 6]): Mark[] => days.map(day => ({ day, start: time, end: 1440, mark: 'no' }))

const SD: Sample = {
  bells: { 'Kelas 1–2': { minutes: 35, counts: [5, 5, 5, 5, 4, 5, 0], breaks: [pause(3)] }, 'Kelas 3–6': { minutes: 35, counts: [7, 7, 7, 7, 4, 6, 0], breaks: [pause(4)] } },
  rooms: [['Lapangan', 1]],
  subjects: [['Upacara', 'UPC', { teaching: 'none' }], ['PAI', 'PAI'], ['PPKn', 'PKN', { teaching: 'class_teacher' }], ['B. Indonesia', 'BIN', { teaching: 'class_teacher' }], ['Matematika', 'MTK', { teaching: 'class_teacher' }], ['IPAS', 'IPS', { teaching: 'class_teacher' }], ['Seni Budaya', 'SBD', { teaching: 'class_teacher' }], ['PJOK', 'PJK', { rooms: ['Lapangan'] }], ['B. Inggris', 'BIG'], ['B. Daerah', 'BDA']],
  classes: [['Kelas 1', '1', 'Kelas 1–2', { teacher: 'SMH' }], ['Kelas 2', '2', 'Kelas 1–2', { teacher: 'IDP' }], ['Kelas 3', '3', 'Kelas 3–6', { teacher: 'RNA' }], ['Kelas 4', '4', 'Kelas 3–6', { teacher: 'AGP' }], ['Kelas 5', '5', 'Kelas 3–6', { teacher: 'DWA' }], ['Kelas 6', '6', 'Kelas 3–6', { teacher: 'BDS' }]],
  teachers: [['Siti Mahmudah', 'SMH'], ['Indah Permata', 'IDP'], ['Rina Astuti', 'RNA'], ['Agung Prakoso', 'AGP'], ['Dewi Anjani', 'DWA'], ['Budi Santosa', 'BDS'], ['Zainal Arifin', 'ZNA'], ['Joko Susilo', 'JKS'], ['Maya Anggraini', 'MYA', { times: off(1, 3, 6) }], ['Sri Wahyuni', 'SRW', { times: off(5) }]],
  lessons: [
    ['UPC', '', 'Kelas 1+Kelas 2, Kelas 3+Kelas 4+Kelas 5+Kelas 6', [1], { fixed: [[1, 1]] }], ['PAI', 'ZNA', 'Kelas 1, Kelas 2', [2, 1]], ['PAI', 'ZNA', 'Kelas 3, Kelas 4, Kelas 5, Kelas 6', [2, 2]], ['PKN', '*', 'Kelas 1, Kelas 2, Kelas 3, Kelas 4, Kelas 5, Kelas 6', [2, 2]],
    ['BIN', '*', 'Kelas 1, Kelas 2', [2, 2, 2, 1]], ['BIN', '*', 'Kelas 3, Kelas 4, Kelas 5, Kelas 6', [2, 2, 2]], ['MTK', '*', 'Kelas 1, Kelas 2, Kelas 3, Kelas 4, Kelas 5, Kelas 6', [2, 2, 1]], ['IPS', '*', 'Kelas 3, Kelas 4, Kelas 5, Kelas 6', [2, 2, 1]],
    ['SBD', '*', 'Kelas 1, Kelas 2, Kelas 3, Kelas 4, Kelas 5, Kelas 6', [2, 1]], ['PJK', 'JKS', 'Kelas 1, Kelas 2, Kelas 3, Kelas 4, Kelas 5, Kelas 6', [3]], ['BIG', 'MYA', 'Kelas 3, Kelas 4, Kelas 5, Kelas 6', [2]], ['BDA', 'SRW', 'Kelas 1, Kelas 2, Kelas 3, Kelas 4, Kelas 5, Kelas 6', [2]],
  ],
  rules: [{ kind: 'only', strict: false, subjects: ['PJK'], edge: 'first', n: 4 }],
}

const SMP: Sample = {
  bells: { Pagi: { counts: [7, 7, 7, 7, 5, 7, 0], breaks: [pause(4)] }, Siang: { start: 750, counts: [7, 7, 7, 7, 5, 7, 0], breaks: [pause(4, 20, 'Salat Asar')] } },
  rooms: [['Lab IPA', 1], ['Lab Komputer', 1], ['Lapangan', 1]],
  subjects: [['Matematika', 'MTK'], ['B. Indonesia', 'BIN'], ['B. Inggris', 'BIG'], ['IPA', 'IPA', { rooms: ['Lab IPA'] }], ['IPS', 'IPS'], ['PAI', 'PAI'], ['PPKn', 'PKN'], ['PJOK', 'PJK', { rooms: ['Lapangan'] }], ['Seni Budaya', 'SBD'], ['Informatika', 'INF', { rooms: ['Lab Komputer'] }]],
  classes: [['VII-A', 'VII', 'Siang'], ['VII-B', 'VII', 'Siang'], ['VII-C', 'VII', 'Siang'], ['VIII-A', 'VIII', 'Pagi'], ['VIII-B', 'VIII', 'Pagi'], ['IX-A', 'IX', 'Pagi'], ['IX-B', 'IX', 'Pagi']],
  teachers: [['Hendri Saputra', 'HDS', { times: from(750) }], ['Lina Marlina', 'LNM'], ['Fitri Handayani', 'FTH', { times: from(750) }], ['Arif Budiman', 'ARB'], ['Yuni Kartika', 'YNK'], ['Galih Pratomo', 'GLP'], ['Nurul Aini', 'NRA', { times: from(750) }], ['Eko Purwanto', 'EKN'], ['Tuti Rahmawati', 'TTA'], ['Rudi Haryanto', 'RDH'], ['Asep Mulyana', 'ASM'], ['Sari Puspita', 'SRP'], ['Dani Kurnia', 'DNK'], ['Vera Oktavia', 'VRO', { times: off(5) }]],
  lessons: [
    ['MTK', 'HDS', 'VIII-A, VIII-B, IX-A, IX-B', [2, 2, 1]], ['MTK', 'LNM', 'VII-A, VII-B, VII-C', [2, 2, 1]], ['BIN', 'FTH', 'VIII-A, VIII-B, IX-A, IX-B', [2, 2, 2]], ['BIN', 'ARB', 'VII-A, VII-B, VII-C', [2, 2, 2]], ['BIG', 'YNK', 'VII-A, VII-B, VII-C', [2, 2]], ['BIG', 'GLP', 'VIII-A, VIII-B, IX-A, IX-B', [2, 2]],
    ['IPA', 'NRA', 'VIII-A, VIII-B, IX-A, IX-B', [2, 2, 1]], ['IPA', 'EKN', 'VII-A, VII-B, VII-C', [2, 2, 1]], ['IPS', 'TTA', 'VIII-A, VIII-B, IX-A, IX-B', [2, 2]], ['IPS', 'RDH', 'VII-A, VII-B, VII-C', [2, 2]], ['PKN', 'RDH', 'VII-A, VII-B, VII-C', [2, 1]], ['PKN', 'SRP', 'VIII-A, VIII-B, IX-A, IX-B', [2, 1]],
    ['PAI', 'ASM', 'VII-A, VII-B, VII-C, VIII-A, VIII-B, IX-A, IX-B', [2, 1]], ['PJK', 'DNK', 'VII-A, VII-B, VII-C, VIII-A, VIII-B, IX-A, IX-B', [3]], ['SBD', 'SRP', 'VIII-A, VIII-B, IX-A, IX-B', [2]], ['SBD', 'VRO', 'VII-A, VII-B, VII-C', [2]], ['INF', 'VRO', 'VII-A, VII-B, VII-C, VIII-A, VIII-B, IX-A, IX-B', [2]],
  ],
  rules: [{ kind: 'patterns', strict: true, n: 2 }],
}

const SMP_SMA: Sample = {
  bells: { SMP: { minutes: 40, counts: [8, 8, 8, 8, 5, 8, 0], breaks: [pause(4)] }, SMA: { minutes: 45, counts: [8, 8, 8, 8, 5, 8, 0], breaks: [pause(4), pause(6)] } },
  rooms: [['Lab IPA', 1], ['Lab Komputer', 1], ['Lapangan', 2]],
  subjects: [['Matematika', 'MTK'], ['B. Indonesia', 'BIN'], ['B. Inggris', 'BIG'], ['IPA', 'IPA', { rooms: ['Lab IPA'] }], ['IPS', 'IPS'], ['PAI', 'PAI'], ['PPKn', 'PKN'], ['PJOK', 'PJK', { rooms: ['Lapangan'] }], ['Seni Budaya', 'SBD'], ['Informatika', 'INF', { rooms: ['Lab Komputer'] }], ['B. Arab', 'ARB'], ['Tahfiz', 'THF'], ['Fisika', 'FIS'], ['Kimia', 'KIM'], ['Biologi', 'BIO', { rooms: ['Lab IPA'] }], ['Sejarah', 'SEJ']],
  classes: [['VII-A', 'VII', 'SMP'], ['VII-B', 'VII', 'SMP'], ['VIII-A', 'VIII', 'SMP'], ['VIII-B', 'VIII', 'SMP'], ['X-A', 'X', 'SMA'], ['X-B', 'X', 'SMA']],
  teachers: [
    ['Fauzan Hakim', 'FZH'], ['Ratna Dewi', 'RTD'], ['Salsabila Nur', 'SLN'], ['Teguh Pratama', 'TGP'], ['Wulan Sari', 'WLS', { times: off(3) }], ['Bagus Wicaksono', 'BGW', { times: off(6) }], ['Hendra Kusuma', 'HDK', { times: off(1) }],
    ['Laila Rahma', 'LLR'], ['Yusuf Ramadhan', 'YSR'], ['Dimas Aryo', 'DMA', { times: off(2, 5, 6) }], ['Rizky Maulana', 'RZM'], ['Nadia Putri', 'NDP', { times: off(5) }], ['Hasan Basri', 'HSB'], ['Umar Said', 'UMS', { load: 30 }],
  ],
  lessons: [
    ['MTK', 'FZH', 'VII-A, VII-B, VIII-A, VIII-B', [2, 2, 1]], ['MTK', 'RTD', 'X-A, X-B', [2, 2, 1]], ['BIN', 'SLN', 'VII-A, VII-B, VIII-A, VIII-B', [2, 2, 1]], ['BIN', 'TGP', 'X-A, X-B', [2, 2]], ['BIG', 'WLS', 'VII-A, VII-B, VIII-A, VIII-B', [2, 2]], ['BIG', 'WLS', 'X-A, X-B', [2, 1]],
    ['IPA', 'BGW', 'VII-A, VII-B, VIII-A, VIII-B', [2, 2]], ['IPS', 'LLR', 'VII-A, VII-B, VIII-A, VIII-B', [2, 2]], ['PAI', 'YSR', 'VII-A, VII-B, VIII-A, VIII-B, X-A, X-B', [2, 1]], ['PKN', 'DMA', 'VII-A, VII-B, VIII-A, VIII-B, X-A, X-B', [2]], ['PJK', 'RZM', 'VII-A+VII-B, VIII-A+VIII-B, X-A+X-B', [2]],
    ['SBD', 'TGP', 'VII-A, VII-B, VIII-A, VIII-B', [2]], ['INF', 'NDP', 'VII-A, VII-B, VIII-A, VIII-B, X-A, X-B', [2]], ['ARB', 'HSB', 'VII-A, VII-B, VIII-A, VIII-B, X-A, X-B', [2, 2]], ['THF', 'UMS', 'VII-A, VII-B, VIII-A, VIII-B', [1, 1, 1, 1, 1]], ['THF', 'UMS', 'X-A, X-B', [1, 1, 1, 1]],
    ['FIS', 'HDK', 'X-A, X-B', [2, 2]], ['KIM', 'HDK', 'X-A, X-B', [2, 2]], ['BIO', 'BGW', 'X-A, X-B', [2, 2]], ['SEJ', 'LLR', 'X-A, X-B', [2]],
  ],
}

const UPPER = 'XI-1, XI-2, XII-1, XII-2', TEN = 'X-1, X-2', PAIRS = 'XI-1+XI-2, XII-1+XII-2', CHOICE = { all: ['Lab IPA', 'Ruang Pilihan'] }
const SMA: Sample = {
  bells: { Umum: { minutes: 45, counts: [9, 9, 9, 9, 7, 0, 0], breaks: [pause(4), pause(6, 40, 'Salat Zuhur')], own: { 1: { start: 420, breaks: [pause(5), pause(7, 40, 'Salat Zuhur')] }, 5: { start: 420, breaks: [pause(4)] } } } },
  rooms: [['Lab IPA', 1], ['Ruang Pilihan', 1], ['Lab Komputer', 1], ['Lapangan', 1]],
  subjects: [
    ['Upacara', 'UPC', { teaching: 'none', rooms: ['Lapangan'] }], ['PAI', 'PAI'], ['PPKn', 'PKN'], ['B. Indonesia', 'BIN'], ['Matematika', 'MTK'], ['B. Inggris', 'BIG'], ['Sejarah', 'SEJ'], ['PJOK', 'PJK', { rooms: ['Lapangan'] }], ['Seni Budaya', 'SBD'], ['Informatika', 'INF', { rooms: ['Lab Komputer'] }],
    ['Fisika', 'FIS'], ['Kimia', 'KIM'], ['Biologi', 'BIO'], ['Geografi', 'GEO'], ['Ekonomi', 'EKO'], ['Sosiologi', 'SOS'], ['Pilihan 1', 'PL1'], ['Pilihan 2', 'PL2'], ['Pilihan 3', 'PL3'],
  ],
  classes: [['X-1', 'X', 'Umum'], ['X-2', 'X', 'Umum'], ['XI-1', 'XI', 'Umum'], ['XI-2', 'XI', 'Umum'], ['XII-1', 'XII', 'Umum'], ['XII-2', 'XII', 'Umum']],
  teachers: [['Anwar Fauzi', 'AWF'], ['Citra Ayu', 'CTA'], ['Bambang Irawan', 'BBI'], ['Mega Utami', 'MGU'], ['Kartika Sari', 'KTS'], ['Farhan Akbar', 'FRA', { times: off(3) }], ['Putri Amalia', 'PTA'], ['Dian Permana', 'DNP', { times: off(5) }], ['Gita Larasati', 'GTS', { times: off(1) }], ['Reza Firmansyah', 'RZF', { times: off(4) }], ['Winda Astari', 'WDA'], ['Adi Nugraha', 'ADN'], ['Tia Rosita', 'TRS']],
  lessons: [
    ['UPC', '', 'X-1+X-2+XI-1+XI-2+XII-1+XII-2', [1], { fixed: [[1, 1]] }], ['PAI', 'AWF', `${TEN}, ${UPPER}`, [2, 1]], ['PKN', 'CTA', `${TEN}, ${UPPER}`, [2]], ['SEJ', 'CTA', `${TEN}, ${UPPER}`, [2]], ['BIN', 'BBI', `${TEN}, ${UPPER}`, [2, 2]], ['MTK', 'MGU', `${TEN}, ${UPPER}`, [2, 2]], ['BIG', 'KTS', `${TEN}, ${UPPER}`, [2, 1]],
    ['PJK', 'ADN', TEN, [3]], ['PJK', 'ADN', UPPER, [2]], ['SBD', 'TRS', `${TEN}, ${UPPER}`, [2]], ['INF', 'TRS', TEN, [2]], ['FIS', 'FRA', TEN, [2]], ['KIM', 'PTA', TEN, [2]], ['BIO', 'DNP', TEN, [2]], ['GEO', 'GTS', TEN, [2]], ['EKO', 'RZF', TEN, [2]], ['SOS', 'WDA', TEN, [2]],
    ['PL1', 'FRA+RZF', PAIRS, [2, 2], { ...CHOICE, note: 'Fisika atau Ekonomi' }], ['PL2', 'PTA+WDA', PAIRS, [2, 2], { ...CHOICE, note: 'Kimia atau Sosiologi' }], ['PL3', 'DNP+GTS', PAIRS, [2, 2], { ...CHOICE, note: 'Biologi atau Geografi' }],
  ],
  rules: [{ kind: 'only', strict: false, subjects: ['PJK'], edge: 'first', n: 4 }, { kind: 'next', strict: false, subjects: ['MTK', 'FIS', 'KIM'] }],
}

const TKJ = 'X TKJ', AKL = 'X AKL', FIRST = `${TKJ}, ${AKL}`, LATER = 'XI TKJ, XI AKL, XII TKJ, XII AKL', ALL = `${FIRST}, ${LATER}`
const SMK: Sample = {
  bells: { Umum: { minutes: 45, counts: [10, 10, 10, 10, 7, 0, 0], breaks: [pause(4), pause(6, 40, 'Salat Zuhur')], own: { 5: { start: 420, breaks: [pause(4)] } } } },
  rooms: [['Lab TKJ 1', 1], ['Lab TKJ 2', 1], ['Lab Akuntansi', 1], ['Lab Komputer', 1], ['Lapangan', 1]],
  subjects: [
    ['PAI', 'PAI'], ['PPKn', 'PKN'], ['B. Indonesia', 'BIN'], ['Matematika', 'MTK'], ['B. Inggris', 'BIG'], ['Sejarah', 'SEJ'], ['PJOK', 'PJK', { rooms: ['Lapangan'] }], ['Seni Budaya', 'SBD'], ['Informatika', 'INF', { rooms: ['Lab Komputer'] }], ['Projek IPAS', 'IPS'],
    ['Dasar TKJ', 'DTK', { rooms: ['Lab TKJ 1', 'Lab TKJ 2'] }], ['Dasar Akuntansi', 'DAK'], ['Praktik TKJ', 'PTK', { rooms: ['Lab TKJ 1', 'Lab TKJ 2'] }], ['Praktik Akuntansi', 'PAK', { rooms: ['Lab Akuntansi', 'Lab Komputer'] }], ['Kewirausahaan', 'PKK'],
  ],
  classes: [[TKJ, 'X', 'Umum'], [AKL, 'X', 'Umum'], ['XI TKJ', 'XI', 'Umum'], ['XI AKL', 'XI', 'Umum'], ['XII TKJ', 'XII', 'Umum'], ['XII AKL', 'XII', 'Umum']],
  teachers: [
    ['Mulyadi Rahman', 'MLR'], ['Endang Suryani', 'EDS'], ['Taufik Ramli', 'TFH'], ['Ningsih Rahayu', 'NGR'], ['Oki Setiawan', 'OKS'], ['Bayu Segara', 'BYS'], ['Lestari Ningrum', 'LSN'], ['Irfan Maulid', 'IFM'], ['Andi Saputro', 'ADS'], ['Wahyu Hidayanto', 'WHH'], ['Rangga Putra', 'RGP'],
    ['Sinta Maharani', 'STM', { times: off(1) }], ['Heru Cahyono', 'HRC'], ['Diah Puspita', 'DHP'], ['Yanti Susanti', 'YTS'], ['Farid Alamsyah', 'FDA'],
  ],
  lessons: [
    ['PAI', 'MLR', ALL, [3]], ['PKN', 'EDS', ALL, [2]], ['SEJ', 'EDS', ALL, [2]], ['BIN', 'TFH', FIRST, [2, 2]], ['BIN', 'TFH', LATER, [2, 1]], ['MTK', 'NGR', FIRST, [2, 2]], ['MTK', 'NGR', LATER, [2, 1]], ['BIG', 'OKS', ALL, [2, 2]], ['PJK', 'BYS', FIRST, [3]], ['PJK', 'BYS', LATER, [2]],
    ['SBD', 'LSN', FIRST, [2]], ['INF', 'LSN', FIRST, [2, 2]], ['IPS', 'IFM', FIRST, [2, 2]], ['DTK', 'ADS', TKJ, [4, 4, 4]], ['DAK', 'YTS', AKL, [4, 4, 4]], ['PKK', 'ADS', 'XI TKJ, XII TKJ', [2, 2]], ['PKK', 'YTS', 'XI AKL, XII AKL', [2, 2]],
    ['PTK', 'WHH+RGP', 'XI TKJ', [6, 6, 6], { across: true }], ['PTK', 'STM+HRC', 'XII TKJ', [6, 6, 6], { across: true }], ['PAK', 'DHP', 'XI AKL', [6, 6, 6], { across: true }], ['PAK', 'FDA', 'XII AKL', [6, 6, 6], { across: true }],
  ],
}

const BOYS = '1 Putra, 2 Putra, 3 Putra', GIRLS = '1 Putri, 2 Putri, 3 Putri', EVERY = `${BOYS}, ${GIRLS}`
const DAILY: LessonMore = { fixed: [[6, 1], [7, 1], [1, 1], [2, 1], [3, 1], [4, 1]], note: 'Tiap ustaz atau ustazah memegang satu halaqah' }
const PESANTREN: Sample = {
  bells: { Umum: { minutes: 45, counts: [8, 8, 8, 8, 0, 8, 8], breaks: [pause(3), pause(7, 40, 'Salat Zuhur')] } },
  sites: ['Kampus Putra', 'Kampus Putri'],
  rooms: [['Masjid', 1, 'Kampus Putra'], ['Musala Putri', 1, 'Kampus Putri'], ['Lapangan Putra', 1, 'Kampus Putra'], ['Lapangan Putri', 1, 'Kampus Putri']],
  subjects: [['Halaqah Tahfiz', 'THF'], ['B. Arab', 'ARB'], ['Nahwu', 'NHW'], ['Sharaf', 'SRF'], ['Fikih', 'FQH'], ['Tafsir', 'TFS'], ['Hadis', 'HDS'], ['Khat', 'KHT'], ['Matematika', 'MTK'], ['IPA', 'IPA'], ['IPS', 'IPS'], ['B. Indonesia', 'BIN'], ['B. Inggris', 'BIG'], ['PJOK', 'PJK']],
  classes: [['1 Putra', '1', 'Umum', { site: 'Kampus Putra' }], ['1 Putri', '1', 'Umum', { site: 'Kampus Putri' }], ['2 Putra', '2', 'Umum', { site: 'Kampus Putra' }], ['2 Putri', '2', 'Umum', { site: 'Kampus Putri' }], ['3 Putra', '3', 'Umum', { site: 'Kampus Putra' }], ['3 Putri', '3', 'Umum', { site: 'Kampus Putri' }]],
  teachers: [
    ['Ahmad Mubarok', 'AMB'], ['Aisyah Humaira', 'ASH'], ['Abdul Karim', 'ABK'], ['Khadijah Zahra', 'KDZ'], ['Ilyas Ma’ruf', 'ILM'], ['Hafsah Nabila', 'HFN'], ['Mahfud Siddiq', 'MFS'], ['Ridwan Saleh', 'RDK'], ['Zahra Aulia', 'ZHA'],
    ['Nabil Fikri', 'NBF'], ['Rohmah Wati', 'RHW'], ['Salman Hafiz', 'SLF'], ['Hilmi Syauqi', 'HMS'], ['Fajar Shodiq', 'FJS', { times: off(1, 3) }], ['Laras Wulandari', 'LRW', { times: off(2, 4) }],
  ],
  lessons: [
    ['THF', 'AMB+ABK+ILM', '1 Putra+2 Putra+3 Putra', [1, 1, 1, 1, 1, 1], { ...DAILY, all: ['Masjid'] }], ['THF', 'ASH+KDZ+HFN', '1 Putri+2 Putri+3 Putri', [1, 1, 1, 1, 1, 1], { ...DAILY, all: ['Musala Putri'] }],
    ['ARB', 'AMB', BOYS, [2, 2, 2]], ['ARB', 'ASH', GIRLS, [2, 2, 2]], ['NHW', 'ABK', BOYS, [2, 1]], ['NHW', 'KDZ', GIRLS, [2, 1]], ['SRF', 'ABK', BOYS, [2]], ['SRF', 'KDZ', GIRLS, [2]], ['TFS', 'ILM', BOYS, [2]], ['TFS', 'HFN', GIRLS, [2]], ['HDS', 'ILM', BOYS, [2]], ['HDS', 'HFN', GIRLS, [2]],
    ['FQH', 'MFS', EVERY, [2, 1]], ['MTK', 'RDK', BOYS, [2, 2, 1]], ['MTK', 'ZHA', GIRLS, [2, 2, 1]], ['IPA', 'NBF', EVERY, [2, 2]], ['BIN', 'RHW', EVERY, [2, 2]], ['BIG', 'SLF', EVERY, [2, 2]], ['IPS', 'HMS', EVERY, [1, 1]], ['KHT', 'HMS', EVERY, [1]],
    ['PJK', 'FJS', BOYS, [2], { all: ['Lapangan Putra'] }], ['PJK', 'LRW', GIRLS, [2], { all: ['Lapangan Putri'] }],
  ],
  rules: [{ kind: 'apart', strict: true, subjects: ['NHW', 'SRF'] }],
}

const SCHOOLS: Record<SampleId, Sample> = { sd: SD, smp: SMP, sma: SMA, smk: SMK, yayasan: SMP_SMA, pesantren: PESANTREN }

export function fillSample(data: Data, kind: SampleId) {
  const sample = SCHOOLS[kind], ids = new Map<string, number>()
  const known = (group: string, name: string) => ids.get(`${group} ${name}`) ?? (() => { throw new Error(`Sample ${kind}: no ${group} ${name}`) })()
  const keep = (group: string, name: string, id: number) => { ids.set(`${group} ${name}`, id); return id }
  const all = (group: string, names: string[] = []) => names.map(name => known(group, name))
  const insert = (table: string, columns: string, ...values: SqlStorageValue[]) => data.rows<{ id: number }>(`INSERT INTO ${table} (${columns}) VALUES (${values.map(() => '?').join(', ')}) RETURNING id`, ...values)[0]!.id

  for (const [name, plan] of Object.entries(sample.bells)) keep('bell', name, insert('jadwal_bells', 'name, days', name, JSON.stringify(daysOf({ start: 420, minutes: 40, own: {}, ...plan }))))
  for (const name of sample.sites ?? []) keep('site', name, insert('jadwal_sites', 'name', name))
  for (const [name, capacity, site] of sample.rooms) keep('room', name, data.add('room', name, { capacity, site_id: site ? known('site', site) : null }))
  sample.subjects.forEach(([name, code, { teaching = 'teacher', rooms } = {}], i) => keep('subject', code, data.add('subject', name, { color: i % 12, teaching, rooms: JSON.stringify(all('room', rooms)) }, code)))
  const head = new Map(sample.classes.map(([name, , , more]) => [name, more?.teacher]))
  const teachersOf = (teachers: string, classes: string[]) => (teachers === '*' ? [head.get(classes[0]!)!] : teachers.split('+').filter(Boolean))
  const lessons = sample.lessons.flatMap(([subject, teachers, groups, blocks, more = {}]) => groups.split(', ').map(group => ({ subject, classes: group.split('+'), teachers: teachersOf(teachers, group.split('+')), blocks, more })))
  for (const [name, code, { times, load = null, maxPerDay = null } = {}] of sample.teachers) {
    const id = keep('teacher', code, data.add('teacher', name, { load, max_per_day: maxPerDay }, code))
    data.setTeacherSubjects(id, all('subject', [...new Set(lessons.filter(lesson => lesson.teachers.includes(code)).map(({ subject }) => subject))]))
    if (times) data.run("INSERT INTO jadwal_times VALUES (?, 'teacher', ?, ?)", data.term, id, JSON.stringify(times))
  }
  for (const [name, level, bell, { teacher, site } = {}] of sample.classes) keep('class', name, data.add('class', name, { level, bell_id: known('bell', bell), teacher_id: teacher ? known('teacher', teacher) : null, site_id: site ? known('site', site) : null }))
  for (const { subject, classes, teachers, blocks, more: { across = false, note = '', fixed = [], all: rooms } } of lessons) {
    data.newLesson(known('subject', subject), all('class', classes), blocks, { teachers: all('teacher', teachers), acrossBreak: across, note, fixed: fixed.map(([day, period]) => ({ day, period })), ...(rooms ? { rooms: all('room', rooms), allRooms: true } : {}) })
  }
  for (const { subjects, edge = 'first', n = 0, classes = [], teachers = [], ...rule } of sample.rules ?? []) data.run('INSERT INTO jadwal_rules (term_id, rule) VALUES (?, ?)', data.term, JSON.stringify({ kind: rule.kind, strict: rule.strict, subjects: all('subject', subjects), classes, teachers, edge, n }))
  data.touch('bells', 'sites', 'rules', 'times')
}
