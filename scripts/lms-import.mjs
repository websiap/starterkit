// One-time import of the old Zaduna Member site (ahwal-course) into a deployed (or local) lms Worker.
// docs/lms/SPEC.md §6. Reads the old SQLite file, creates the accounts that matter (admins and members with an
// enrollment) with temporary passwords, then sends courses, enrollments, completions and notes in one request.
//
//   LMS_ADMIN_USERNAME=... LMS_ADMIN_PASSWORD=... bun scripts/lms-import.mjs \
//     --db ~/Projects/ahwal-course/zadunamember.db --url https://lms.<account>.workers.dev --out ~/zaduna-accounts.csv
//
// --dry-run reads and checks everything and prints counts; it sends nothing. The signed-in account must be an admin
// (the one created on /setup). Accounts that already exist are left alone. Temporary passwords go to --out only
// (mode 600, outside this repository): usernames and passwords are never printed. A new admin account asks for the
// signed-in admin's own password again (setting auth.confirmAdminChanges): the script sends LMS_ADMIN_PASSWORD.
import { Database } from 'bun:sqlite'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { relative, resolve } from 'node:path'
import { parseBundle } from '../src/features/lms/contract.ts'

const args = process.argv.slice(2)
const option = (name) => { const index = args.indexOf(`--${name}`); return index >= 0 ? args[index + 1] : undefined }
const dryRun = args.includes('--dry-run')
const expand = (path) => resolve(path.replace(/^~(?=\/|$)/, homedir()))
const dbPath = option('db') && expand(option('db'))
const url = option('url')?.replace(/\/+$/, '')
const out = option('out') && expand(option('out'))
const skip = new Set((option('skip-courses') ?? 'test').split(',').filter(Boolean))
if (!dbPath || !existsSync(dbPath)) throw new Error('Give --db <path to the old SQLite file>.')
if (!dryRun) {
  if (!url) throw new Error('Give --url <Worker origin>.')
  if (!out) throw new Error('Give --out <file for temporary passwords> (outside this repository).')
  if (!relative(resolve(import.meta.dir, '..'), out).startsWith('..')) throw new Error('--out must be outside this repository.')
  if (existsSync(out)) throw new Error(`${out} exists already; choose another path.`)
}

// ---- Read the old database (read-only).
const db = new Database(dbPath, { readonly: true })
const all = (query, ...params) => db.query(query).all(...params)
/** `2025-01-02 03:04:05` (SQLite CURRENT_TIMESTAMP, UTC) or ISO → `2025-01-02T03:04:05.000Z`. */
const iso = (value) => {
  const text = String(value ?? '')
  const date = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text) ? `${text.replace(' ', 'T')}Z` : text)
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}
const warnings = []
/** https and data:image URLs are kept; anything else (http, empty) becomes empty (the first video's thumbnail shows). */
const image = (value, slug) => {
  const text = String(value ?? '').trim()
  if (!text || /^https:\/\/\S+$/.test(text) || /^data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+$/.test(text)) return text.length <= 200_000 ? text : (warnings.push(`gambar kursus ${slug} terlalu besar, dikosongkan`), '')
  warnings.push(`gambar kursus ${slug} bukan https, dikosongkan`)
  return ''
}

const courses = all(`SELECT id, slug, title, description, featured_image, status, created_at FROM courses ORDER BY created_at`).filter((course) => !skip.has(course.slug))
const courseSlug = new Map(courses.map((course) => [course.id, course.slug]))
const bundle = { courses: [], enrollments: [], completions: [], notes: [] }
for (const course of courses) {
  const topics = all('SELECT id, title FROM topics WHERE course_id = ? ORDER BY sort_order', course.id).map((topic) => ({
    title: topic.title.trim(),
    lessons: all(`SELECT slug, title, content, video_url, video_playback_hours AS h, video_playback_minutes AS m, video_playback_seconds AS s
      FROM lessons WHERE topic_id = ? ORDER BY sort_order`, topic.id).map((lesson) => {
      const seconds = lesson.h * 3600 + lesson.m * 60 + lesson.s
      return { slug: lesson.slug, title: lesson.title.trim(), content: lesson.content ?? '', video_url: (lesson.video_url ?? '').trim(), duration_seconds: seconds > 0 ? seconds : null }
    }),
  }))
  bundle.courses.push({ slug: course.slug, title: course.title.trim(), description: course.description ?? '', image_url: image(course.featured_image, course.slug),
    status: course.status === 'published' ? 'published' : 'draft', created_at: iso(course.created_at), topics })
}

const enrollments = all(`SELECT e.id, e.course_id, e.enrolled_at, u.username FROM enrollments e JOIN users u ON u.id = e.user_id`).filter((row) => courseSlug.has(row.course_id))
const enrollmentIds = new Set(enrollments.map((row) => row.id))
bundle.enrollments = enrollments.map((row) => ({ username: row.username, course: courseSlug.get(row.course_id), enrolled_at: iso(row.enrolled_at) }))
bundle.completions = all(`SELECT c.enrollment_id, c.completed_at, l.slug AS lesson, e.course_id, u.username FROM enrollment_completed_lessons c
  JOIN enrollments e ON e.id = c.enrollment_id JOIN users u ON u.id = e.user_id JOIN lessons l ON l.id = c.lesson_id`)
  .filter((row) => enrollmentIds.has(row.enrollment_id))
  .map((row) => ({ username: row.username, course: courseSlug.get(row.course_id), lesson: row.lesson, completed_at: iso(row.completed_at) }))
bundle.notes = all(`SELECT n.enrollment_id, n.note, n.updated_at, l.slug AS lesson, e.course_id, u.username FROM lesson_notes n
  JOIN enrollments e ON e.id = n.enrollment_id JOIN users u ON u.id = e.user_id JOIN lessons l ON l.id = n.lesson_id`)
  .filter((row) => enrollmentIds.has(row.enrollment_id) && row.note.trim())
  .map((row) => ({ username: row.username, course: courseSlug.get(row.course_id), lesson: row.lesson, note: row.note, updated_at: iso(row.updated_at) }))

// The accounts that matter: every admin, and every member with an enrollment in an imported course. Admins come first:
// only they need the password again, so a refusal stops the run before any member is made.
const enrolledNames = new Set(bundle.enrollments.map((row) => row.username.toLowerCase()))
const accounts = all('SELECT username, role FROM users').filter((user) => user.role === 'admin' || enrolledNames.has(user.username.toLowerCase()))
  .map((user) => ({ username: user.username, role: user.role === 'admin' ? 'admin' : 'member' }))
  .sort((a, b) => Number(b.role === 'admin') - Number(a.role === 'admin'))
db.close()

const checked = parseBundle(bundle)
if (typeof checked === 'string') throw new Error(`Data lama tidak lolos pemeriksaan: ${checked}`)
const payload = JSON.stringify(bundle)
const lessons = bundle.courses.reduce((sum, course) => sum + course.topics.reduce((n, topic) => n + topic.lessons.length, 0), 0)
console.log(`Kursus ${bundle.courses.length}, topik ${bundle.courses.reduce((n, c) => n + c.topics.length, 0)}, pelajaran ${lessons}, pendaftaran ${bundle.enrollments.length}, selesai ${bundle.completions.length}, catatan ${bundle.notes.length}.`)
console.log(`Akun: ${accounts.filter((a) => a.role === 'admin').length} admin, ${accounts.filter((a) => a.role === 'member').length} member. Ukuran data: ${Math.round(payload.length / 1024)} KB (batas 512 KB).`)
for (const warning of warnings) console.log(`Peringatan: ${warning}.`)
if (payload.length > 512 * 1024) throw new Error('Data lebih dari 512 KB: satu permintaan tidak cukup.')
if (dryRun) process.exit(0)

// ---- Talk to the Worker as an admin.
const adminName = process.env.LMS_ADMIN_USERNAME
const adminPassword = process.env.LMS_ADMIN_PASSWORD
if (!adminName || !adminPassword) throw new Error('Set LMS_ADMIN_USERNAME and LMS_ADMIN_PASSWORD (the admin created on /setup).')
const origin = new URL(url).origin
const login = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: adminName, password: adminPassword }) })
if (!login.ok) throw new Error(`Login admin gagal (${login.status}).`)
const cookie = login.headers.get('set-cookie')?.split(';')[0]
if (!cookie) throw new Error('Login tidak mengembalikan sesi.')
const api = async (path, method = 'GET', body) => {
  const response = await fetch(`${origin}${path}`, { method, headers: { Origin: origin, Cookie: cookie, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = await response.json().catch(() => ({}))
  return { status: response.status, data }
}

// Readable temporary passwords: 20 characters from an alphabet without look-alikes.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
const temporaryPassword = () => [...randomBytes(20)].map((byte) => ALPHABET[byte % ALPHABET.length]).join('')

const created = []
let existing = 0
for (const account of accounts) {
  const found = await api(`/api/admin/users?${new URLSearchParams({ q: account.username, size: '50' })}`)
  if (found.status !== 200) throw new Error(`Daftar akun gagal dibaca (${found.status}).`)
  if (found.data.items.some((user) => user.username.toLowerCase() === account.username.toLowerCase())) { existing++; continue }
  const password = temporaryPassword()
  const result = await api('/api/admin/users', 'POST', { username: account.username, password, role: account.role, ...(account.role === 'admin' ? { current_password: adminPassword } : {}) })
  if (result.status !== 201 && account.role === 'admin') {
    throw new Error(`Membuat akun admin ditolak (${result.status}): ${result.data.error ?? ''} Akun admin baru meminta kata sandi admin yang masuk (LMS_ADMIN_PASSWORD); periksa, lalu jalankan lagi.`)
  }
  if (result.status !== 201) throw new Error(`Membuat akun ke-${created.length + existing + 1} gagal (${result.status}): ${result.data.error ?? ''}`)
  created.push({ username: account.username, password, role: account.role })
}
await writeFile(out, ['username,password,role', ...created.map((a) => `${a.username},${a.password},${a.role}`)].join('\n') + '\n', { mode: 0o600 })
console.log(`Akun dibuat ${created.length}, sudah ada ${existing}. Kata sandi sementara: ${out}`)

const imported = await api('/api/admin/lms/import', 'POST', bundle)
if (imported.status !== 201) throw new Error(`Impor ditolak (${imported.status}): ${imported.data.error ?? ''}`)
const r = imported.data
console.log(`Impor selesai: ${r.courses} kursus, ${r.topics} topik, ${r.lessons} pelajaran, ${r.enrollments} pendaftaran, ${r.completions} selesai, ${r.notes} catatan.`)
