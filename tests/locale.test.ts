import { describe, expect, it } from 'vitest'
import { addressed } from '@/app.config'
import { LOCALE, parts, t } from '@/locale'
import msMY from '@/locale/ms-MY'
import { formatNumber, groupAsTyped, parseNumber } from '@/ui/number'

const CATALOGS = { 'ms-MY': msMY }

// The starter's folders in src/features/. A new one goes here too (the first test below says so).
const STARTER_FEATURES = ['auth', 'backup', 'brand', 'home', 'list', 'mail', 'mcp', 'notes', 'settings', 'site']
const features = new Set(Object.keys(import.meta.glob('/src/features/*/**/*.{ts,tsx}')).map(file => file.split('/')[3]!))
const IS_STARTER = Object.keys(import.meta.glob('/src/project/**')).length === 0

// The starter's own source: a project's plugins and src/project/ write their own language.
const sources = Object.entries(import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.ts', '!/src/project/**', '!/src/locale/**'], { eager: true, query: '?raw', import: 'default' }))
  .filter(([file]) => { const plugin = /^\/src\/features\/([^/]+)\//.exec(file)?.[1]; return !plugin || STARTER_FEATURES.includes(plugin) })
  .map(([file, source]) => ({ file, source: withoutComments(source) }))

/** Comments start a line or follow a space here, so a glob or a URL in a string is not taken for one. */
function withoutComments(source: string): string {
  return source.replace(/(^|[\s{])\/\*[\s\S]*?\*\//g, '$1').replace(/(^|\s)\/\/.*$/gm, '$1')
}

const TEXT = String.raw`'((?:[^'\\\n]|\\.)*)'`
const unescape = (text: string) => text.replace(/\\(.)/g, (_, char: string) => char === 'n' ? '\n' : char)

/** The keys a source asks for: the first text of each `t(`, `rich(`, and `you(` (a catalog translates its first form). */
function keysOf(source: string): string[] {
  return [...source.matchAll(new RegExp(String.raw`(?<![\w.$])(?:t|rich|you)\(\s*${TEXT}`, 'g'))].map(match => unescape(match[1]!))
}

/** Calls whose key is not a literal, so `keysOf` cannot see it. */
function unreadable(source: string): string[] {
  return [...source.matchAll(/(?<![\w.$])(?:t|rich|you)\((?!\s*'|\s*you\(\s*').{0,60}/g)].map(match => match[0])
}

// Words only Indonesian text has: enough of the common ones that a sentence or a button rarely has none of them.
const INDONESIAN = /(?<![\w./$-])(?:yang|tidak|belum|sudah|untuk|dengan|dari|atau|dan|ini|itu|akan|bisa|harus|hanya|lalu|agar|semua|setiap|baru|lagi|saat|anda|akun|masuk|keluar|daftar|sandi|pengguna|peran|nama|gagal|coba|simpan|menyimpan|tersimpan|hapus|dihapus|menghapus|ubah|mengubah|diubah|ganti|tambah|buat|buka|tutup|batal|batalkan|pilih|pilihan|cari|kirim|unduh|unggah|muat|memuat|salin|tempel|lanjut|kembali|halaman|pengaturan|catatan|judul|isi|wajib|sementara|aktif|nonaktif|aktifkan|permintaan|valid\.|salah|ditemukan|terlalu|maksimal|minimal|angka|karakter|baris|kolom|tanggal|hari|bulan|tahun|gambar|ikon|pratinjau|koneksi|akses|izinkan|aplikasi|pengelolaan|beranda|bantuan|tema|terang|gelap|situs|lainnya|aksi|selesai|periksa|lemah|kuat|cukup)(?![\w/-])/i

/** Indonesian in strings (and, in a .tsx file, between tags) outside `t`, `rich`, and `you`. */
function untranslated(source: string, jsx = true): string[] {
  const rest = source
    .replace(new RegExp(String.raw`(?<![\w.$])you\(\s*${TEXT}\s*,\s*(?:${TEXT}|[^,)]*\([^)]*\)[^,)]*${TEXT}\s*:\s*${TEXT})`, 'g'), 'CALL(')
    .replace(new RegExp(String.raw`(?<![\w.$])(?:t|rich)\(\s*${TEXT}`, 'g'), 'CALL(')
  const strings = /'(?:[^'\\\n]|\\.)*'|"[^"\n]*"|`(?:[^`\\]|\\.)*`/g
  const between = /[>}][^<>{}=;'`]+(?=[<{])/g
  return [...rest.matchAll(strings), ...(jsx ? rest.matchAll(between) : [])]
    .map(match => match[0]).filter(text => INDONESIAN.test(text))
}

// Not shown to a person: passwords too common to be strong, and the type of ProjectConfig `address`.
const NOT_TEXT = ['/src/ui/password-strength.ts', '/src/server/plugin.ts']

describe('the starter in another language', () => {
  it('reads the starter source', () => {
    if (IS_STARTER) expect([...features].sort()).toEqual(STARTER_FEATURES)
    expect(sources.length).toBeGreaterThan(100)
    expect(sources.flatMap(({ source }) => keysOf(source)).length).toBeGreaterThan(400)
  })

  it.each(Object.entries(CATALOGS))('%s translates every text, with the same placeholders', (_, catalog) => {
    const keys = new Set(sources.flatMap(({ source }) => keysOf(source)))
    const placeholders = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort()
    expect([...keys].filter(key => !catalog[key]), 'without a translation').toEqual([])
    expect(Object.keys(catalog).filter(key => !keys.has(key)), 'translated but no longer used').toEqual([])
    expect([...keys].filter(key => catalog[key] && placeholders(catalog[key]).join() !== placeholders(key).join()), 'other placeholders').toEqual([])
  })

  it('asks for its texts with a literal key', () => {
    expect(sources.filter(({ file }) => file !== '/src/app.config.ts' && file !== '/src/ui/rich.tsx')
      .flatMap(({ file, source }) => unreadable(source).map(call => `${file}: ${call}`))).toEqual([])
  })

  it('has no Indonesian text outside t()', () => {
    expect(sources.filter(({ file }) => !NOT_TEXT.includes(file))
      .flatMap(({ file, source }) => untranslated(source, file.endsWith('.tsx')).map(text => `${file}: ${text}`))).toEqual([])
  })

  it('finds a text that was not wrapped', () => {
    for (const source of [`toast('Gagal menyimpan.')`, `<Button>Simpan</Button>`, `<p>{count} baris siap</p>`, 'const a = `Hapus ${name}?`', `<A title="Cari" />`, `<b>{t('Simpan')} lalu keluar</b>`]) {
      expect(untranslated(source), source).not.toEqual([])
    }
    expect(untranslated(`<Button title={t('Cari')}>{busy ? t('Menyimpan…') : you('Akun Anda', 'Akunmu')}</Button>`)).toEqual([])
  })
})

describe('t', () => {
  it('runs in Indonesian here, whatever the project sets', () => {
    expect(LOCALE).toBe('id-ID')
    expect(t('Simpan')).toBe('Simpan')
  })

  it('fills placeholders, and takes the translation when the catalog has one', () => {
    const catalog = { 'Hapus {name}?': 'Padam {name}?' }
    expect(t('Hapus {name}?', { name: 'Budi' })).toBe('Hapus Budi?')
    expect(t('Hapus {name}?', { name: 'Budi' }, catalog)).toBe('Padam Budi?')
    expect(t('Ubah {name}', { name: '{name} $&' }, catalog)).toBe('Ubah {name} $&')
    expect(t('Isi {lain}', { name: 'Budi' })).toBe('Isi {lain}')
    expect(parts('Ketik {name} dulu', { name: 1 })).toEqual(['Ketik ', 1, ' dulu'])
  })

  it('has one form of address outside Indonesian', () => {
    expect(addressed('kamu', 'akun Anda', 'akunmu', 'ms-MY')).toBe('akun Anda')
  })
})

describe('numbers in Malay notation', () => {
  const locale = 'ms-MY'

  it('writes commas between thousands and a dot before decimals', () => {
    expect(formatNumber(123456789, { decimals: 2, locale })).toBe('1,234,567.89')
    expect(formatNumber(-1234, { negative: 'parentheses', locale })).toBe('(1,234)')
  })

  it('reads them back, and refuses the Indonesian notation', () => {
    expect(parseNumber('RM 1,234.50', { decimals: 2, locale })).toEqual({ ok: true, value: 123450 })
    expect(parseNumber('1.5', { decimals: 2, locale })).toEqual({ ok: true, value: 150 })
    expect(parseNumber('1.234.567,89', { decimals: 2, locale }).ok).toBe(false)
  })

  it('regroups while typing', () => {
    expect(groupAsTyped('1234.5', { decimals: 2, locale })).toBe('1,234.5')
    expect(groupAsTyped('RM 1000', { locale })).toBe('RM 1000')
  })
})
