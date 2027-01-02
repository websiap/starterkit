// The type form (SPEC §7.6): what the browser and the Durable Object share. Names are made from labels once and then
// stay, so renaming moves no data. Pure.
import { RESERVED_FIELDS, type Definition, type Field, type FieldType } from './contract'

export const KINDS: Record<FieldType, { label: string; about: string; example: string }> = {
  text: { label: 'Teks pendek', about: 'Satu baris: nama, ukuran, tempat.', example: 'Gayo Wine Process' },
  textarea: { label: 'Teks panjang', about: 'Beberapa baris, tanpa gaya.', example: 'Fermentasi panjang. 200 gram.' },
  markdown: { label: 'Tulisan berformat', about: 'Tebal, judul kecil, daftar, gambar di dalam tulisan.', example: 'Penjelasan lengkap sebuah layanan' },
  integer: { label: 'Angka', about: 'Angka bulat, tanpa koma: harga, stok, lama.', example: '85.000' },
  boolean: { label: 'Ya atau tidak', about: 'Satu sakelar.', example: 'Tersedia: Ya' },
  date: { label: 'Tanggal', about: 'Dipilih dari kalender.', example: '17 Januari 2027' },
  select: { label: 'Pilihan', about: 'Pilih satu dari daftar yang Anda tulis.', example: '200 gram, 500 gram, 1 kg' },
  image: { label: 'Gambar', about: 'Satu gambar dari Media.', example: 'Foto produk' },
  relations: { label: 'Ambil beberapa dari konten lain', about: 'Pilih beberapa isi dari jenis konten lain.', example: 'Produk terkait' },
  link: { label: 'Tautan', about: 'Alamat web, atau halaman di situs ini.', example: 'Toko online Anda' },
  email: { label: 'Email', about: 'Satu alamat email.', example: 'halo@usaha.id' },
  relation: { label: 'Ambil dari konten lain', about: 'Pilih satu isi dari jenis konten lain.', example: 'Kategori untuk artikel' },
  group: { label: 'Kelompok isian', about: 'Beberapa isian yang selalu bersama.', example: 'Ukuran: panjang, lebar, tinggi' },
  repeater: { label: 'Daftar berbaris', about: 'Baris yang bisa ditambah, diurutkan, dan dihapus.', example: 'Varian: ukuran dan harga' },
  gallery: { label: 'Galeri', about: 'Beberapa gambar berurutan.', example: 'Foto produk dari beberapa sisi' },
}

/** A label as a lowercase ASCII key: words joined by `joiner`, starting with a letter. */
function keyOf(label: string, joiner: string, fallback: string): string {
  const words = label.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  const key = words.join(joiner).slice(0, 30).replace(/[-_]+$/, '')
  return !key ? fallback : /^[a-z]/.test(key) ? key : `${fallback}${joiner}${key}`.slice(0, 30)
}

function free(root: string, joiner: string, taken: ReadonlySet<string>): string {
  let name = root
  for (let n = 2; taken.has(name); n++) name = `${root}${joiner}${n}`
  return name
}

/** A field name from its label, unlike `taken` and the names Ruang keeps for itself. */
export const fieldName = (label: string, taken: ReadonlySet<string>) => free(keyOf(label, '_', 'isian'), '_', new Set([...taken, ...RESERVED_FIELDS]))
/** A type ID from its name, unlike the IDs in use. */
export const typeId = (label: string, taken: ReadonlySet<string>) => free(keyOf(label, '-', 'jenis'), '-', new Set([...taken, 'new']))

/** Ready-made types the create dialog offers. */
export type Example = { key: string; about: string; pages: boolean; label: string; singular: string; fields: Field[] }
const title = (label: string): Field => ({ name: fieldName(label, new Set()), type: 'text', label, required: true, public: true })
export const EXAMPLES: Example[] = [
  { key: 'produk', label: 'Produk', singular: 'produk', pages: true, about: 'Barang yang Anda jual.', fields: [
    title('Nama'),
    { name: 'harga', type: 'integer', label: 'Harga (Rp)', public: true, min: 0, format: 'rupiah' },
    { name: 'foto', type: 'image', label: 'Foto', public: true },
    { name: 'penjelasan', type: 'markdown', label: 'Penjelasan', public: true },
  ] },
  { key: 'layanan', label: 'Layanan', singular: 'layanan', pages: true, about: 'Jasa yang bisa dipesan.', fields: [
    title('Nama'),
    { name: 'ringkasan', type: 'textarea', label: 'Ringkasan', public: true },
    { name: 'gambar', type: 'image', label: 'Gambar', public: true },
    { name: 'cara_menentukan_harga', type: 'select', label: 'Cara menentukan harga', required: true, public: false, options: ['Harga tetap', 'Tanya dulu'] },
    { name: 'harga', type: 'integer', label: 'Harga (Rp)', public: true, showIf: { field: 'cara_menentukan_harga', value: 'Harga tetap' }, min: 0, format: 'rupiah' },
    { name: 'penjelasan', type: 'markdown', label: 'Penjelasan', public: true },
  ] },
  { key: 'tim', label: 'Tim', singular: 'anggota tim', pages: true, about: 'Orang-orang di usaha Anda.', fields: [
    title('Nama'),
    { name: 'jabatan', type: 'text', label: 'Jabatan', public: true },
    { name: 'foto', type: 'image', label: 'Foto', public: true },
    { name: 'cerita_singkat', type: 'textarea', label: 'Cerita singkat', public: true },
  ] },
  { key: 'testimoni', label: 'Testimoni', singular: 'testimoni', pages: false, about: 'Kata pelanggan. Tanpa halaman sendiri.', fields: [
    title('Nama pelanggan'),
    { name: 'kutipan', type: 'textarea', label: 'Kutipan', required: true, public: true, maxLength: 500 },
    { name: 'asal', type: 'text', label: 'Asal', public: true },
    { name: 'foto', type: 'image', label: 'Foto', public: true },
  ] },
  { key: 'acara', label: 'Acara', singular: 'acara', pages: true, about: 'Kegiatan dengan tanggal.', fields: [
    title('Nama acara'),
    { name: 'tanggal', type: 'date', label: 'Tanggal', required: true, public: true },
    { name: 'tempat', type: 'text', label: 'Tempat', public: true },
    { name: 'biaya', type: 'select', label: 'Biaya', public: true, options: ['Gratis', 'Berbayar'] },
    { name: 'harga_tiket', type: 'integer', label: 'Harga tiket (Rp)', public: true, showIf: { field: 'biaya', value: 'Berbayar' }, min: 0, format: 'rupiah' },
    { name: 'keterangan', type: 'markdown', label: 'Keterangan', public: true },
  ] },
]

// ---- What the form sends and gets back ---------------------------------------------------------------------------

/** A save of the form. `schemaVersion` is the version the owner loaded (0 for a new type), `token` that of the summary. */
/** `values` answers the summary's questions, per entry: what the field holds instead; "" leaves it empty. */
export type TypeSave = { definition: unknown; schemaVersion: number; token?: string; values?: TypeAnswers; pages?: WantedPages; pagesWere?: string }
/** Pages at an address, none (null), or as they are (left out). */
export type WantedPages = { address: string } | null
/**
 * The pages of a type. `editable`: the form may turn them on and off and change the address; not for a built-in type or
 * routes the advanced screens arranged otherwise. `custom`: some page's template is no longer Ruang's.
 */
/** Why a type cannot be deleted, and, when it can, what goes with it besides its form. */
export type TypeDeletion = { blocked: string[]; removes: string[] }
export type PagesState = { on: boolean; address: string; editable: boolean; custom: boolean }
/** What a save that changes the pages says they were when the form was opened: pages do not move the schema version. */
export const pagesMark = (pages: PagesState) => `${pages.on} ${pages.address}`
export type TypeAnswers = Record<string, Partial<Record<'draft' | 'published' | 'both', Record<string, unknown>>>>
/** An entry a line is about. `which` is absent when the draft and the published version are the same. */
export type PlanRow = { title: string; from: string; to: string; which?: 'draft' | 'published' }
/** `more` is how many rows are counted but not listed. */
export type PlanLine = { text: string; rows?: PlanRow[]; more?: number }
/** What one line of a summary lists: as many as a top-level change can have (1,000 entries, draft and published). */
/** More values than this to answer refuse the save: a dialog with thousands of inputs cannot be used. */
export const QUESTION_LIMIT = 100
export const LISTED_ROWS = 2_000
/** A value the change cannot carry over by itself. */
export type TypeQuestion = { entry: number; which: 'draft' | 'published' | 'both'; title: string; field: string; raw: string; problem: string }
export type TypePlan = { token: string; isNew: boolean; lines: PlanLine[]; blocked: string[]; questions: TypeQuestion[]; entries: number }
export type TypeInfo = {
  definition: Definition
  schemaVersion: number
  /** A shipped type: it takes new fields and new labels only. `locked` names its shipped fields. */
  builtin: boolean
  locked: string[]
  entries: number
  /** More than one save may rewrite (MIGRATION_LIMITS): only a change that rewrites few of them, or none, saves. */
  large: boolean
  pages: PagesState
  deletion: TypeDeletion
  /** Per field, the entries that hold a value in their draft or published version. */
  filled: Record<string, number>
}

/** The types every site starts with (builtin.ts): they can be extended, not reshaped or deleted. */
export const BUILTIN_IDS: readonly string[] = ['artikel', 'halaman', 'kategori']
