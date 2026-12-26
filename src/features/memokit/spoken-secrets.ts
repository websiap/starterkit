// Finds secrets written in ordinary sentences, in Indonesian, Malay, and English: "Kata sandi wifi rumah adalah melati123".
// A secret needs three things: a name (kata sandi, PIN, ...), a link word or sign after it (adalah, itu, :, ...), and a
// value that looks like a secret. Hiding cannot be undone, so an unclear case stays as typed (privacy.test.ts lists both sides).

/**
 * What the name says about its value. `pin`: digits only. `password`: also a lone plain word after ":" or "=".
 * `code`: names with other meanings too (Sandi is a person, "pass" is a ticket). `key`: long and mixed.
 */
type Kind = 'pin' | 'password' | 'code' | 'key'
const NAMES: [Kind, string][] = [
  ['password', String.raw`kata[ -]?sandi|kata[ -]?laluan|passwords?|passphrase`],
  ['code', String.raw`(?:kode?|access|security)[ -](?:akses|rahasia|rahsia|sandi|laluan|keamanan|keselamatan|code)|passcode|pass|pwd|pw|sandi`],
  ['pin', String.raw`kode?[ -](?:pin|otp|verifikasi|pengesahan)|pin|otp`],
  ['key', String.raw`(?:kunci|secret|private)[ -](?:api|rahasia|key)|api[ -]?key|token`],
]
const NAME = new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${NAMES.map(([kind, words]) => `(?<${kind}>${words})`).join('|')})(?<owner>-?(?:nya|ku|mu))?(?![\p{L}\p{N}_])`, 'giu')

/** Between a name and its value. `weak` ones have other uses ("kata sandi itu ..."), so the value must also end the clause. */
const LINK = /(?<weak>,?[\s*_]+(?:itu|jadi)\s+)|(?<word>,?[\s*_]+(?:adalah|ialah|yaitu|iaitu|yakni|menjadi|is|was|changed to|-{1,2}>|[→|])\s+)|(?<sign>["'*_]*\s*[:=])/giu
const REACH = 120
const MAX_WORDS = 7
const FILLER = /^(?:(?:sekarang|kini|masih|tetap|now|still)[ \t]+){1,2}/i
/** A name after one of these is not what the value belongs to: "harga pin: 5000", "orang yang mengganti kata sandi adalah admin01". */
const OTHER_SUBJECT = /(?<![\p{L}\p{N}])(?:harga|biaya|jumlah|total|stok|ukuran|panjang|tahun|tanggal|versi|halaman|alamat|email|surel|situs|tautan|link|aplikasi|program|algoritma|orang|petugas|pemegang|pengelola|yang|siapa|cara|price|length|version|app|boarding|bus|day|season)(?![\p{L}\p{N}])/iu
/** The value after one of these belongs to that word, not to the name before it: "kata sandi wifi dan nomor meja: 1234". */
const NEW_SUBJECT = /(?<![\p{L}\p{N}])(?:nomor|nomer|nombor|harga|biaya|jumlah|total|alamat|meja|kode|kod|tanggal|jam|pukul|sebelum|setelah|sesudah|karena|kerana|sebab|supaya|agar|lalu|kemudian|layanan|komponen|kolom|tabel|berkas|fungsi|variabel|batas|before|after|because|model|limit|usage|endpoint|service|server|library|lib|hash|hashing|algorithm|policy|version|rate|count|component|field|table|build|branch|file|function|variable|timeout|expiry|ttl|port|id)(?![\p{L}\p{N}])/iu

/** "All tests pass and the build is node20": these names are also a verb or a technical term, so a new clause ends their reach. */
const CONJUNCTION = /(?<![\p{L}\p{N}])(?:dan|and|the|or|atau)(?![\p{L}\p{N}])/iu

const UNIT = /^[ \t]*(?:karakter|aksara|digit|angka|huruf|buah|biji|pcs|rupiah|ribu|juta|ringgit|orang|akun|kali|menit|detik|jam|hari|bulan|tahun|ms|seconds?|characters?|digits?|letters?|times|days?|%)(?![\p{L}\p{N}])/iu
/** Letters with digits that are ordinary words: names of methods and products, versions, and counts. */
const KNOWN = /^(?:sha-?\d+|md5|aes-?\d*|rsa-?\d*|bcrypt|argon2(?:id|i|d)?|pbkdf2|base64|utf-?8|wpa\d?(?:-\w+)?|[1-9]fa|1password|(?:var)?char(?:\(?\d+)?|int\d+|windows-?\d+|office-?\d+|web\d|v?\d+(?:\.\d+)+|ke-?\d+|\d+(?:an|x|st|nd|rd|th|gb|mb|kb|rb|jt|k|digit|karakter|huruf|angka|hari|jam|menit|bulan|tahun|kali))$/i
const EMAIL = /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/
const ADDRESS = /^(?:https?:|www\.|[/\\])|^[\w-]+(?:\.[a-z]{2,})+(?:\/|$)/i
/** Words that describe a password after ":", instead of being one. Words with di-, ter-, and ber- (disimpan, terlampir) count too. */
const PLAIN = /^(?:rahasia|penting|wajib|opsional|lupa|kosong|kosongkan|belum|sudah|tidak|sama|aman|lemah|kuat|baru|lama|salah|benar|lihat|tanya|hubungi|minta|cek|tips|contoh|panduan|aturan|syarat|catatan|optional|required|none|secret|unknown|same|forgotten|(?:di|ter|ber)\p{L}{4,})$/iu

const OPENING = /^[("'“‘`*_~[<{]+/
const CLOSING = /[.,;:)"'”’`*_~\]>}]+$/
const JOINED = /^["'”’`*_)]*[ \t]*(?:\b(?:dan|atau|and|or)\b|[/&])[ \t]*/i
const CLAUSE_END = /^["'”’`*_)]*(?:[.,;!?|]|\s*$|[ \t]*[\r\n]|[ \t]+(?:dan|atau|ya|and|or)(?![\p{L}\p{N}])|[ \t]*\()/iu

/** Whether one word looks like a secret by itself. `core` is without quotes and closing punctuation. */
function looksSecret(kind: Kind, core: string, name: string): boolean {
  if (/^\d+$/.test(core)) {
    if (kind === 'key') return false
    if (kind === 'pin') return core.length >= 4 && core.length <= 8
    // "Sandi" may be a person, whose number is a phone number.
    return name.toLowerCase() === 'sandi' ? core.length >= 6 && !core.startsWith('08') : core.length >= 4
  }
  if (kind === 'pin' || core.length < 4 || EMAIL.test(core) || ADDRESS.test(core)) return false
  const plain = core.replace(/[!?]+$/, '')
  if (KNOWN.test(plain) || !/\p{L}/u.test(plain)) return false
  if (/\d/.test(plain)) return kind !== 'key' || (plain.length >= 10 && !plain.includes('-') && (plain.match(/\d+/g)?.length ?? 0) + (plain.match(/[^\d]+/g)?.length ?? 0) >= 3)
  return kind !== 'key' && /[!@#$%^&*_+~?]/.test(plain)
}

/** The end of the secret that starts at `from`, or null. `sign`: after ":" or "=", where a lone word is a value too. */
function secretAt(text: string, from: number, kind: Kind, name: string, link: 'weak' | 'word' | 'sign'): { start: number; end: number } | null {
  const token = /^\S+/.exec(text.slice(from, from + 300))?.[0]
  if (!token || token.includes('RAHASIA_DISEMBUNYIKAN')) return null
  const start = from + (OPENING.exec(token)?.[0].length ?? 0)
  const core = text.slice(start, from + token.length).replace(CLOSING, '')
  if (!core) return null
  const end = start + core.length
  const rest = text.slice(end, end + 60)
  if (link === 'weak' && !CLAUSE_END.test(rest)) return null
  if (kind === 'pin') {
    // "482 913": groups of digits that end the clause.
    const groups = /^\d{2,4}(?: \d{2,4}){1,3}(?![\p{L}\p{N}])/u.exec(text.slice(start, start + 24))?.[0]
    const digits = groups?.replace(/ /g, '').length ?? 0
    if (groups && digits >= 4 && digits <= 8 && CLAUSE_END.test(text.slice(start + groups.length, start + groups.length + 60))) return { start, end: start + groups.length }
  }
  if (looksSecret(kind, core, name)) return UNIT.test(rest) ? null : { start, end }
  // Not secret by its looks: only a lone word that is quoted, or that fills the line after "kata sandi:".
  if (kind === 'pin' || kind === 'key' || !/^\p{L}{4,}[!?]*$/u.test(core) || PLAIN.test(core.replace(/[!?]+$/, ''))) return null
  if (/["'“‘`]$/.test(text.slice(from, start)) && /^["'”’`]/.test(rest)) return { start, end }
  return kind === 'password' && link === 'sign' && /^["'”’`*_).,;]*[ \t]*(?:[\r\n]|$)/.test(rest) ? { start, end } : null
}

/** Replaces the secrets of such sentences by `hidden`; the words around them stay. */
export function hideSpokenSecrets(text: string, hidden: string): string {
  const found = new Map<number, number>()
  for (const match of text.matchAll(NAME)) {
    const groups = match.groups!
    const kind = NAMES.find(([kind]) => groups[kind])![0]
    const name = groups[kind]!
    const after = match.index + match[0].length
    const clause = text.slice(Math.max(0, match.index - 60), match.index).split(/[.,;:?!\r\n|]|(?<![\p{L}\p{N}])(?:dan|and)(?![\p{L}\p{N}])|&/iu).pop()!
    const otherSubject = OTHER_SUBJECT.test(clause)
    const loose = kind === 'key' || /^(?:pass|pw|pwd)$/i.test(name)

    // Hides the value at `from`, and the one joined to it ("budi01 dan melati123").
    const hide = (from: number, link: 'weak' | 'word' | 'sign'): boolean => {
      let hit = false
      for (let count = 0; count < 3; count++) {
        const value = secretAt(text, from, kind, name, link)
        if (value) { hit = true; found.set(value.start, value.end) }
        const end = value?.end ?? from + (/^[\p{L}\p{N}._-]+/u.exec(text.slice(from, from + 100))?.[0].length ?? 0)
        const joined = JOINED.exec(text.slice(end, end + 20))?.[0]
        if (!joined || end === from) break
        from = end + joined.length
      }
      return hit
    }

    // "PIN-nya 4821": the suffix does the work of a link word.
    if (/nya$/i.test(groups.owner ?? '') && !otherSubject) {
      const gap = /^[ \t]+/.exec(text.slice(after, after + 10))?.[0]
      if (gap && hide(after + gap.length, 'weak')) continue
    }
    const reach = text.slice(after, after + REACH)
    for (const link of reach.matchAll(LINK)) {
      const between = reach.slice(0, link.index)
      if (/[.,;:?!](?:\s|$)|[\r\n]/.test(between) || NEW_SUBJECT.test(between) || (loose && CONJUNCTION.test(between)) || (between.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) > MAX_WORDS) break
      const strength = link.groups!.weak ? 'weak' : link.groups!.word ? 'word' : 'sign'
      if (otherSubject && !/menjadi|jadi|changed to/i.test(link[0])) continue
      let from = after + link.index + link[0].length
      // A clock or a ratio (08:30) is not a link.
      if (strength === 'sign' && /\d$/.test(between) && /^\d/.test(text.slice(from, from + 1))) continue
      // After ":" the value may be on the next line, alone.
      const gap = /^[*_]*[ \t]*(\r?\n[ \t]*)?/.exec(text.slice(from, from + 40))!
      from += strength === 'sign' ? gap[0].length : 0
      if (gap[1] && strength === 'sign' && !/^\S+[ \t]*(?:[\r\n]|$)/.test(text.slice(from, from + 300))) continue
      from += FILLER.exec(text.slice(from, from + 40))?.[0].length ?? 0
      if (hide(from, strength)) break
    }
  }
  let result = '', position = 0
  for (const [start, end] of [...found].sort((a, b) => a[0] - b[0])) {
    if (start < position) continue
    result += text.slice(position, start) + hidden
    position = end
  }
  return result + text.slice(position)
}
