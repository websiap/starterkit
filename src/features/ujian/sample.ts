// The sample of the first run: one question of every type, two that share a text, and a formula. Written for this app.
export const SAMPLE_BANK = { name: 'Contoh: semua tipe soal', subject: 'Contoh' }
export const SAMPLE_EXAM = { title: 'Contoh ujian', subject: 'Contoh' }
export const SAMPLE_PASSAGE = {
  title: 'Hutan bakau',
  body: `**Hutan bakau di tepi pantai**

Hutan bakau tumbuh di pantai yang berlumpur dan digenangi air laut saat pasang. Akarnya yang rapat menahan lumpur, sehingga garis pantai tidak mudah terkikis ombak.

Di antara akar itu, ikan kecil, udang, dan kepiting mencari makan dan berlindung. Banyak ikan yang ditangkap nelayan di laut lepas menghabiskan masa mudanya di sana. Ketika bakau ditebang untuk tambak, hasil tangkapan nelayan di sekitarnya sering ikut berkurang.`,
}
type Sample = { type: string; body: string; content: unknown; explanation?: string; points?: number; tags?: string[]; passage?: true }
export const SAMPLE_QUESTIONS: Sample[] = [
  { type: 'single', passage: true, tags: ['bacaan'], body: 'Mengapa garis pantai yang ditumbuhi bakau tidak mudah terkikis?', explanation: 'Paragraf pertama: akar yang rapat menahan lumpur.',
    content: { options: [{ t: 'Akar bakau menahan lumpur', ok: true }, { t: 'Air laut tidak sampai ke bakau' }, { t: 'Bakau menyerap air laut' }, { t: 'Pantainya terbuat dari batu' }] } },
  { type: 'multiple', passage: true, tags: ['bacaan'], points: 2, body: 'Menurut bacaan, apa saja yang hidup di antara akar bakau?', explanation: 'Ikan kecil, udang, dan kepiting disebut di paragraf kedua.',
    content: { options: [{ t: 'Udang', ok: true }, { t: 'Kepiting', ok: true }, { t: 'Paus' }, { t: 'Ikan kecil', ok: true }, { t: 'Penguin' }] } },
  { type: 'single', tags: ['matematika'], body: 'Berapa nilai $x$ pada persamaan $\\frac{x}{3} + 2 = 7$?', explanation: '$\\frac{x}{3} = 5$, jadi $x = 15$.',
    content: { options: [{ t: '$5$' }, { t: '$9$' }, { t: '$15$', ok: true }, { t: '$27$' }] } },
  { type: 'truefalse', tags: ['ipa'], points: 3, body: 'Tentukan benar atau salah.', explanation: 'Bunyi memerlukan medium, jadi tidak merambat di ruang hampa.',
    content: { rows: [{ t: 'Bumi mengelilingi Matahari', ok: true }, { t: 'Bunyi merambat di ruang hampa', ok: false }, { t: 'Es mengapung di air', ok: true }] } },
  { type: 'match', tags: ['ips'], points: 3, body: 'Pasangkan provinsi dengan ibu kotanya.', content: { pairs: [{ l: 'Bali', r: 'Denpasar' }, { l: 'Maluku', r: 'Ambon' }, { l: 'Riau', r: 'Pekanbaru' }], extra: ['Kupang'] } },
  { type: 'order', tags: ['ipa'], points: 4, body: 'Urutkan daur hidup kupu-kupu, mulai dari telur.', content: { items: ['Telur', 'Ulat', 'Kepompong', 'Kupu-kupu'] } },
  { type: 'category', tags: ['ipa'], points: 4, body: 'Kelompokkan hewan berikut menurut makanannya.', content: { groups: ['Pemakan tumbuhan', 'Pemakan daging'], items: [{ t: 'Sapi', g: 0 }, { t: 'Harimau', g: 1 }, { t: 'Kambing', g: 0 }, { t: 'Elang', g: 1 }] } },
  { type: 'short', tags: ['matematika'], body: 'Hasil dari $7 : 2$ adalah …', explanation: 'Jawaban 3,5 dan 3.5 sama-sama diterima.', content: { answers: ['3,5', '7/2'] } },
  { type: 'blank', tags: ['ips'], points: 2, body: 'Proklamasi kemerdekaan Indonesia dibacakan pada tahun [[1]] di kota [[2]].', content: { blanks: [['1945'], ['Jakarta']] } },
  { type: 'essay', tags: ['bahasa'], points: 5, body: 'Tulis dua kalimat tentang manfaat menanam pohon di halaman sekolah.', content: { rubric: 'Menyebut paling sedikit dua manfaat, misalnya teduh dan udara lebih bersih, dalam dua kalimat lengkap.' } },
]
