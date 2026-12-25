// Enters the drafts of apps (docs/installer/content/<usecase>.md and their pictures) into a running installer, through
// the same API as /admin/rilis. How to run it: docs/installer/content/README.md.
//
//   bun scripts/enter-draft.ts <usecase>... [--url https://...]
//   bun scripts/enter-draft.ts --semua [--url https://...]
//
// The username and password are asked in the terminal and only sent to the site's login; they are never stored, printed,
// or taken from arguments or the environment. Nothing is written before the person types "ya".
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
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

type Files = Map<string, Uint8Array<ArrayBuffer>>
/** An app whose draft changes something, as it was when its changes were listed. */
type Job = { usecase: string; draft: Draft; files: Files; hashes: Map<string, string>; before: AdminApp; changes: Changes }

function readDraft(usecase: string): { usecase: string; draft: Draft; files: Files; hashes: Map<string, string> } {
  const path = join(CONTENT, `${usecase}.md`)
  if (!existsSync(path)) throw new Stop(`Draf tidak ada: ${path}`)
  const parsed = parseDraft(usecase, readFileSync(path, 'utf8'))
  if ('problems' in parsed) throw new Stop(`Draf ${usecase} belum bisa dipakai. Tidak ada yang diubah.\n${parsed.problems.map(line => `  - ${line}`).join('\n')}`)
  const files: Files = new Map()
  for (const { file } of parsed.draft.pictures) {
    if (!existsSync(join(CONTENT, file))) throw new Stop(`Gambar tidak ada: ${join(CONTENT, file)}`)
    const bytes = new Uint8Array(readFileSync(join(CONTENT, file)))
    if (!bytes.length || bytes.length > MAX_PICTURE) throw new Stop(`Gambar ${file} kosong atau lebih dari 2 MB.`)
    files.set(file, bytes)
  }
  return { usecase, draft: parsed.draft, files, hashes: new Map([...files].map(([file, bytes]) => [file, sha256(bytes)])) }
}

async function main() {
  const args = process.argv.slice(2)
  const at = args.indexOf('--url')
  const [url] = at < 0 ? [LOCAL] : args.splice(at, 2).slice(1)
  const every = args.length === 1 && args[0] === '--semua'
  const usecases = every ? readdirSync(CONTENT).filter(name => name.endsWith('.md') && name !== 'README.md').map(name => name.slice(0, -3)).sort() : [...new Set(args)]
  if (!url || !usecases.length || !usecases.every(name => USECASE.test(name))) throw new Stop('Cara pakai: bun scripts/enter-draft.ts <aplikasi>... [--url https://alamat-situs]\nSemua draf: bun scripts/enter-draft.ts --semua [--url https://alamat-situs]')
  const address = siteOf(url)
  if ('error' in address) throw new Stop(address.error)
  const drafts = usecases.map(readDraft) // every draft is checked before the first question
  if (!process.stdin.isTTY) throw new Stop('Jalankan di terminal: nama pengguna dan kata sandi ditanyakan di sana.')

  console.log(`Draf ${usecases.join(', ')} untuk ${address.base}${address.local ? ' (lokal)' : ' (SITUS ASLI)'}`)
  const api = site(address.base)
  const read = async () => new Map((await api.json<{ apps: AdminApp[] }>('GET', '/api/admin/releases')).apps.map(app => [app.usecase, app]))
  try {
    const username = (await ask('Nama pengguna admin: ')).trim()
    await api.login(username, await ask('Kata sandi (tidak tampil): ', true))

    const apps = await read()
    const jobs: Job[] = [], same: string[] = [], missing: string[] = []
    for (const { usecase, draft, files, hashes } of drafts) {
      const before = apps.get(usecase)
      if (!before) { missing.push(usecase); continue }
      if (files.size) for (const { key } of before.settings?.screenshots ?? []) {
        const hash = await api.pictureHash(key)
        if (hash) hashes.set(key, hash)
      }
      const changes = changesFor(draft, before, hashes)
      if (nothingToDo(changes)) same.push(usecase)
      else jobs.push({ usecase, draft, files, hashes, before, changes })
      if (nothingToDo(changes) && !changes.skipped.length) continue
      console.log([`\n== ${usecase} ==`, ...describe(changes)].join('\n'))
      if (!before.settings) console.log('Aplikasi ini belum pernah diatur admin. Ia tetap tersembunyi sampai Anda menampilkannya.')
    }
    console.log('')
    if (same.length) console.log(`Tidak ada yang perlu diubah: ${same.join(', ')}.`)
    if (missing.length) console.log(`Dilewati, belum punya rilis di ${address.base}: ${missing.join(', ')}.`)
    if (!jobs.length) {
      if (!same.length) throw new Stop('Tidak ada yang bisa disimpan.')
      return
    }

    console.log(`Yang akan diubah: ${jobs.length} aplikasi.`)
    typed = '' // only an answer given after reading the list counts
    if ((await ask('\nKetik "ya" untuk menyimpan: ')).trim().toLowerCase() !== 'ya') return console.log('Tidak ada yang diubah.')
    await write(jobs, api, read)
    const after = await read()
    const different = jobs.filter(job => { const app = after.get(job.usecase); return !app || !nothingToDo(changesFor(job.draft, app, job.hashes)) })
    if (different.length) throw new Stop(`Sudah dikirim, tetapi isinya belum sama dengan draf: ${different.map(job => job.usecase).join(', ')}. Jalankan lagi untuk melihat bedanya.`)
    console.log(`Selesai (pengunjung bisa melihat isi lama sampai sekitar lima menit):\n${jobs.map(job => `  ${address.base}/aplikasi/${job.usecase}`).join('\n')}`)
  } finally {
    await api.logout().then(() => {}, () => console.error('Gagal keluar dari akun. Sesi ini berakhir sendiri nanti.'))
  }
}

/** App by app: page, notes, then pictures in the draft's order. Stops at the first failure and tells what was saved. */
async function write(jobs: Job[], api: ReturnType<typeof site>, read: () => Promise<Map<string, AdminApp>>) {
  const steps = jobs.flatMap(({ usecase, before, changes, files }) => {
    const path = `/api/admin/releases/${usecase}`
    const own: { label: string; run: () => Promise<unknown> }[] = [
      ...changes.save ? [{ label: 'halaman aplikasi', run: () => api.json('PUT', path, changes.save) }] : [],
      ...changes.notes.map(note => ({ label: `catatan ${note.version}`, run: () => api.json('PUT', `${path}/notes/${note.version}`, { notes: note.new }) })),
      ...changes.pictures.map(({ file, caption, kind }) => ({ label: `gambar ${file.split('/')[1]}`, run: () => {
        const form = new FormData()
        form.set('file', new File([files.get(file)!], file.split('/')[1]!, { type: TYPES[file.split('.').pop()!]! }))
        form.set('caption', caption)
        form.set('kind', kind)
        return api.json('POST', `${path}/screenshots`, form)
      } })),
    ]
    // Right before the app's first write, not only before the first app: a long run must not undo someone's edit.
    const unchanged = async () => {
      const now = (await read()).get(usecase)
      if (JSON.stringify([now?.settings, now?.notes, now?.versions]) !== JSON.stringify([before.settings, before.notes, before.versions])) throw new Stop(`Isi ${usecase} baru saja diubah orang lain.`)
    }
    return own.map(({ label, run }, index) => ({ label: `${usecase}: ${label}`, check: index ? null : unchanged, run }))
  })
  const list = (items: typeof steps) => items.map(item => item.label).join(', ') || 'tidak ada'
  for (const [index, { label, check, run }] of steps.entries()) {
    const saved = `Sudah tersimpan: ${list(steps.slice(0, index))}.`
    const stopped = (why: string) => new Stop(`${why}\n${saved}\nBelum disimpan: ${list(steps.slice(index))}.\nJalankan lagi untuk melanjutkan.`)
    if (interrupted) throw stopped('Dihentikan.')
    try { await check?.() } catch (error) { throw stopped((error as Error).message) }
    if (interrupted) throw stopped('Dihentikan.')
    try {
      await run()
      console.log(`Tersimpan: ${label}`)
    } catch (error) {
      throw new Stop(`${(error as Error).message}\n${saved}\nGagal atau belum pasti: ${label}.\nBelum disimpan: ${list(steps.slice(index + 1))}.\nJalankan lagi untuk melanjutkan.`)
    }
  }
}

try { await main() } catch (error) {
  if (!(error instanceof Stop)) throw error
  console.error(error.message)
  process.exitCode = 1
}
