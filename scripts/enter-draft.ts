// Enters the draft of an app (docs/installer/content/<usecase>.md and its pictures) into a running installer, through
// the same API as /admin/rilis. How to run it: docs/installer/content/README.md.
//
//   bun scripts/enter-draft.ts <usecase> [--url https://...]
//
// The username and password are asked in the terminal and only sent to the site's login; they are never stored, printed,
// or taken from arguments or the environment. Nothing is written before the person types "ya".
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mediaUrl, USECASE, type AdminApp } from '../src/features/installer/contract'
import { changesFor, describe, nothingToDo, parseDraft, printable, type Changes, type Draft } from './lib/app-draft'
import { siteOf } from './lib/site-address'

const CONTENT = fileURLToPath(new URL('../docs/installer/content', import.meta.url))
const LOCAL = 'http://localhost:5173'
const MAX_PICTURE = 2 * 1024 * 1024 // IMAGE_MAX_BYTES in src/features/installer/releases.ts
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }

/** A message for the person; anything else that is thrown is a fault in this script. */
class Stop extends Error {}
let interrupted = false
process.on('SIGINT', () => { interrupted = true })

// Typed ahead or pasted with line breaks: kept for the next question.
let typed = ''
/** Asks in the terminal. Raw mode, so the terminal itself echoes nothing; `hidden` keeps the answer off the screen. */
async function ask(label: string, hidden = false): Promise<string> {
  if (interrupted) throw new Stop('Dibatalkan.')
  const { stdin, stdout } = process
  // Before the question: an answer that comes at once must not be echoed either.
  stdin.setRawMode(true)
  stdout.write(label)
  stdin.resume()
  let answer = ''
  try {
    return await new Promise<string>((done, fail) => {
      const read = (chunk: Buffer | string) => {
        const chars = [...typed + chunk.toString()]
        typed = ''
        while (chars.length) {
          const char = chars.shift()!
          if (char === '\r' || char === '\n') {
            typed = chars.join('').replace(/^\n/, '')
            stdin.off('data', read)
            return done(answer)
          }
          if (char === '\x03' || char === '\x04') { stdin.off('data', read); return fail(new Stop('Dibatalkan.')) }
          if (char === '\x7f' || char === '\b') {
            if (answer && !hidden) stdout.write('\b \b')
            answer = [...answer].slice(0, -1).join('')
          } else if (char >= ' ') {
            answer += char
            if (!hidden) stdout.write(char)
          }
        }
      }
      stdin.on('data', read)
      if (typed) read('')
    })
  } finally {
    stdin.setRawMode(false)
    stdin.pause()
    stdout.write('\n')
  }
}

function site(base: string) {
  let cookie = ''
  async function send(method: string, path: string, body?: unknown): Promise<Response> {
    const form = body instanceof FormData
    let response: Response
    try {
      response = await fetch(base + path, {
        // Origin: what the site checks on every write. No redirect: the password goes to the address that was given only.
        method, redirect: 'manual', signal: AbortSignal.timeout(60_000),
        headers: { Origin: base, ...(cookie && { Cookie: cookie }), ...(body !== undefined && !form && { 'Content-Type': 'application/json' }) },
        body: form ? body : body === undefined ? undefined : JSON.stringify(body),
      })
    } catch { throw new Stop(`${base} tidak menjawab.`) }
    if (response.status >= 300 && response.status < 400) throw new Stop(`${base} mengalihkan ke alamat lain. Pakai alamat akhirnya di --url.`)
    return response
  }
  async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await send(method, path, body)
    const answer = await response.json().catch(() => null) as { error?: unknown } | null
    if (response.ok && answer) return answer as T
    throw new Stop(typeof answer?.error === 'string' ? printable(answer.error) : `${base} menjawab HTTP ${response.status}.`)
  }
  return {
    json,
    async login(username: string, password: string) {
      const response = await send('POST', '/api/auth/login', { username, password })
      cookie = response.headers.getSetCookie().map(line => line.split(';')[0]!).filter(pair => !pair.endsWith('=')).join('; ')
      const answer = await response.json().catch(() => null) as { error?: string; user?: { role: string; must_change_password: boolean } } | null
      if (!response.ok || !answer?.user) throw new Stop(`Gagal masuk: ${printable(answer?.error ?? `HTTP ${response.status}`)}`)
      if (answer.user.must_change_password) throw new Stop('Ganti dulu kata sandi akun ini di situsnya, lalu jalankan lagi.')
      if (answer.user.role !== 'admin') throw new Stop('Akun ini bukan admin.')
    },
    async logout() {
      if (!cookie) return
      await json('POST', '/api/auth/logout', {})
      cookie = ''
    },
    /** SHA-256 of a public picture, or null when it cannot be read. */
    async pictureHash(key: string) {
      const response = await send('GET', mediaUrl(key))
      return response.ok ? sha256(new Uint8Array(await response.arrayBuffer())) : null
    },
  }
}
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

function readDraft(usecase: string): { draft: Draft; files: Map<string, Uint8Array<ArrayBuffer>> } {
  const path = join(CONTENT, `${usecase}.md`)
  if (!existsSync(path)) throw new Stop(`Draf tidak ada: ${path}`)
  const parsed = parseDraft(usecase, readFileSync(path, 'utf8'))
  if ('problems' in parsed) throw new Stop(`Draf belum bisa dipakai. Tidak ada yang diubah.\n${parsed.problems.map(line => `  - ${line}`).join('\n')}`)
  const files = new Map<string, Uint8Array<ArrayBuffer>>()
  for (const { file } of parsed.draft.pictures) {
    if (!existsSync(join(CONTENT, file))) throw new Stop(`Gambar tidak ada: ${join(CONTENT, file)}`)
    const bytes = new Uint8Array(readFileSync(join(CONTENT, file)))
    if (!bytes.length || bytes.length > MAX_PICTURE) throw new Stop(`Gambar ${file} kosong atau lebih dari 2 MB.`)
    files.set(file, bytes)
  }
  return { draft: parsed.draft, files }
}

async function main() {
  const args = process.argv.slice(2)
  const at = args.indexOf('--url')
  const [url] = at < 0 ? [LOCAL] : args.splice(at, 2).slice(1)
  const [usecase = ''] = args
  if (!url || args.length !== 1 || !USECASE.test(usecase)) throw new Stop('Cara pakai: bun scripts/enter-draft.ts <aplikasi> [--url https://alamat-situs]')
  const address = siteOf(url)
  if ('error' in address) throw new Stop(address.error)
  const { draft, files } = readDraft(usecase)
  if (!process.stdin.isTTY) throw new Stop('Jalankan di terminal: nama pengguna dan kata sandi ditanyakan di sana.')

  console.log(`Draf ${usecase} untuk ${address.base}${address.local ? ' (lokal)' : ' (SITUS ASLI)'}`)
  const api = site(address.base)
  try {
    const username = (await ask('Nama pengguna admin: ')).trim()
    await api.login(username, await ask('Kata sandi (tidak tampil): ', true))

    const hashes = new Map([...files].map(([file, bytes]) => [file, sha256(bytes)]))
    const read = async () => {
      const app = (await api.json<{ apps: AdminApp[] }>('GET', '/api/admin/releases')).apps.find(item => item.usecase === usecase)
      if (!app) throw new Stop(`Aplikasi ${usecase} belum punya rilis di ${address.base}.`)
      for (const { key } of draft.pictures.length ? app.settings?.screenshots ?? [] : []) if (!hashes.has(key)) {
        const hash = await api.pictureHash(key)
        if (hash) hashes.set(key, hash)
      }
      return app
    }
    const before = await read()
    const changes = changesFor(draft, before, hashes)
    console.log(['', ...describe(changes)].join('\n'))
    if (nothingToDo(changes)) return console.log('Tidak ada yang perlu diubah.')
    if (!before.settings) console.log('Aplikasi ini belum pernah diatur admin. Ia tetap tersembunyi sampai Anda menampilkannya.')

    typed = '' // only an answer given after reading the list counts
    if ((await ask('\nKetik "ya" untuk menyimpan: ')).trim().toLowerCase() !== 'ya') return console.log('Tidak ada yang diubah.')
    const now = await read()
    if (JSON.stringify([now.settings, now.notes, now.versions]) !== JSON.stringify([before.settings, before.notes, before.versions])) throw new Stop('Isinya baru saja diubah orang lain. Tidak ada yang disimpan; jalankan lagi.')
    await write(usecase, changes, files, api)
    if (!nothingToDo(changesFor(draft, await read(), hashes))) throw new Stop('Sudah dikirim, tetapi isinya belum sama dengan draf. Jalankan lagi untuk melihat bedanya.')
    console.log(`Selesai. Lihat ${address.base}/aplikasi/${usecase} (pengunjung bisa melihat isi lama sampai sekitar lima menit).`)
  } finally {
    await api.logout().then(() => {}, () => console.error('Gagal keluar dari akun. Sesi ini berakhir sendiri nanti.'))
  }
}

/** Page, notes, then pictures in the draft's order. Stops at the first failure and tells what was saved. */
async function write(usecase: string, changes: Changes, files: Map<string, Uint8Array<ArrayBuffer>>, api: ReturnType<typeof site>) {
  const path = `/api/admin/releases/${usecase}`
  const steps: { label: string; run: () => Promise<unknown> }[] = [
    ...changes.save ? [{ label: 'Halaman aplikasi', run: () => api.json('PUT', path, changes.save) }] : [],
    ...changes.notes.map(note => ({ label: `Catatan ${note.version}`, run: () => api.json('PUT', `${path}/notes/${note.version}`, { notes: note.new }) })),
    ...changes.pictures.map(({ file, caption, kind }) => ({ label: `Gambar ${file}`, run: () => {
      const form = new FormData()
      form.set('file', new File([files.get(file)!], file.split('/')[1]!, { type: TYPES[file.split('.').pop()!]! }))
      form.set('caption', caption)
      form.set('kind', kind)
      return api.json('POST', `${path}/screenshots`, form)
    } })),
  ]
  const list = (items: typeof steps) => items.map(item => item.label).join(', ') || 'tidak ada'
  for (const [index, step] of steps.entries()) {
    if (interrupted) throw new Stop(`Dihentikan.\nSudah tersimpan: ${list(steps.slice(0, index))}.\nBelum disimpan: ${list(steps.slice(index))}.\nJalankan lagi untuk melanjutkan.`)
    try {
      await step.run()
      console.log(`Tersimpan: ${step.label}`)
    } catch (error) {
      throw new Stop(`${(error as Error).message}\nSudah tersimpan: ${list(steps.slice(0, index))}.\nGagal atau belum pasti: ${step.label}.\nBelum disimpan: ${list(steps.slice(index + 1))}.\nJalankan lagi untuk melanjutkan.`)
    }
  }
}

try { await main() } catch (error) {
  if (!(error instanceof Stop)) throw error
  console.error(error.message)
  process.exitCode = 1
}
