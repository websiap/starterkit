// Demo data for development: one realistic company ("CV Karya Bangun Nusantara", an interior and renovation
// contractor) with people in every role, team and project rooms, boards with cards in every stage, checklists,
// comments with mentions, chats, direct messages, announcements, documents, files, events, check-ins (one opens its
// first round two minutes after seeding), and recurring cards.
//
// A month of history: the API stamps everything "now", so after creating the cards the seeder moves them back in time
// through a development-only route (POST /api/admin/ruangtim/dev/backdate, dev.ts): when each card was created and
// moved, when checklist items were ticked and comments written, and past check-in rounds with answers. It ends by
// printing the numbers Laporan Kinerja should show for the last 30 days, to check the report by hand.
//
// Everything goes through the HTTP API of a running dev server, as people would do it: access rules, activity,
// notifications, and card move history are filled in by the app itself. Run it against an EMPTY database:
//
//   bun run dev                       (in one terminal)
//   bun run seed:demo [base-url]      (default http://localhost:5173, or SEED_URL)
//
// To start over: stop the dev server, move or delete .wrangler/state, start it again, and seed.
// Every account's password is "Demo-2026!".

const BASE = (process.argv[2] ?? process.env.SEED_URL ?? 'http://localhost:5173').replace(/\/$/, '')
const PASSWORD = 'Demo-2026!'
const DOMAIN = 'karyabangun.test'
const TZ_OFFSET_HOURS = 7 // Asia/Jakarta

// ---- HTTP ----

const cookieOf = response => (response.headers.getSetCookie?.() ?? [response.headers.get('set-cookie') ?? ''])
  .map(line => line.split(';')[0]).filter(Boolean).join('; ')

async function request(session, path, method = 'GET', body) {
  const headers = { Origin: BASE }
  if (session?.cookie) headers.Cookie = session.cookie
  let payload
  if (body instanceof FormData) payload = body
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
  const response = await fetch(BASE + path, { method, headers, body: payload, redirect: 'manual' })
  const text = await response.text()
  const data = text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text
  return { response, status: response.status, data }
}

async function api(session, path, method = 'GET', body) {
  const { status, data } = await request(session, path, method, body)
  if (status >= 400) throw new Error(`${method} ${path} → ${status}: ${typeof data === 'object' ? data.error : data}`)
  return data
}

async function login(email) {
  const { response, status } = await request(null, '/api/auth/login', 'POST', { username: email, password: PASSWORD })
  if (status !== 200) throw new Error(`login ${email} → ${status}`)
  return cookieOf(response)
}

// ---- Time: wall-clock times in Jakarta, relative to today ----

const DAY = 86_400_000
const today = (() => {
  const wib = new Date(Date.now() + TZ_OFFSET_HOURS * 3_600_000)
  return Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate()) - TZ_OFFSET_HOURS * 3_600_000
})()
/** `days` from today at `hour`:`minute` Jakarta time. */
const at = (days, hour = 17, minute = 0) => today + days * DAY + (hour * 60 + minute) * 60_000

// ---- Rich text ----

/** A TipTap document from paragraphs; `@{Name}` becomes a mention of that person. */
function doc(...paragraphs) {
  return {
    type: 'doc',
    content: paragraphs.map(text => {
      if (Array.isArray(text)) return { type: 'bulletList', content: text.map(item => ({ type: 'listItem', content: [{ type: 'paragraph', content: inline(item) }] })) }
      return { type: 'paragraph', content: inline(text) }
    }),
  }
}
function inline(text) {
  const parts = []
  for (const [index, piece] of text.split(/@\{([^}]+)\}/).entries()) {
    if (index % 2 === 1) {
      const person = people[piece]
      if (!person) throw new Error(`unknown person in mention: ${piece}`)
      parts.push({ type: 'mention', attrs: { id: String(person.id), label: person.name } })
    } else if (piece) parts.push({ type: 'text', text: piece })
  }
  return parts.length ? parts : undefined
}

// ---- Files: small but valid ----

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAGElEQVR4nGNkYPjPQAxgYhhVSF+FDAwAZ0wBEHH0dZQAAAAASUVORK5CYII='), c => c.charCodeAt(0))
function pdf(title) {
  const text = `BT /F1 18 Tf 72 720 Td (${title.replace(/[()\\]/g, '')}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let body = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((object, index) => { offsets.push(body.length); body += `${index + 1} 0 obj\n${object}\nendobj\n` })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(body)
}
function upload(session, targetType, targetId, name, type, bytes) {
  const form = new FormData()
  form.set('file', new File([bytes], name, { type }))
  form.set('targetType', targetType)
  form.set('targetId', String(targetId))
  return api(session, '/api/ruangtim/files', 'POST', form)
}

// ---- People ----

/** @type {Record<string, { id: number; name: string; cookie: string; email: string }>} */
const people = {}
const PEOPLE = [
  ['Rina Hartono', 'rina', 'owner'],
  ['Ade Kurniawan', 'ade', 'admin'],
  ['Mira Lestari', 'mira', 'manager'],
  ['Fajar Nugroho', 'fajar', 'manager'],
  ['Koko Wijaya', 'koko', 'contributor'],
  ['Sinta Maharani', 'sinta', 'contributor'],
  ['Budi Santoso', 'budi', 'member'],
  ['Dewi Anggraini', 'dewi', 'member'],
  ['Yusuf Hidayat', 'yusuf', 'member'],
  ['Lestari Putri', 'lestari', 'member'],
]
const p = short => Object.values(people).find(person => person.email.startsWith(`${short}@`))
const ids = (...shorts) => shorts.map(short => p(short).id)

async function setupPeople() {
  const [ownerName, ownerShort] = PEOPLE[0]
  const email = `${ownerShort}@${DOMAIN}`
  const registered = await request(null, '/api/auth/register', 'POST', { username: email, password: PASSWORD })
  if (registered.status !== 200) {
    console.error(`Tidak bisa membuat akun pertama (${registered.status}). Seeder butuh database kosong:`)
    console.error('hentikan dev server, pindahkan atau hapus .wrangler/state, jalankan lagi `bun run dev`, lalu seed ulang.')
    process.exit(1)
  }
  const owner = { id: registered.data.user.id, name: ownerName, cookie: cookieOf(registered.response), email }
  people[ownerName] = owner
  await api(owner, '/api/ruangtim/me', 'PATCH', { fullName: ownerName, status: 'Di kantor Senin–Jumat' })
  await api(owner, '/api/admin/ruangtim/company', 'POST', { name: 'CV Karya Bangun Nusantara', timeZone: 'Asia/Jakarta' })
  for (const [name, short, role] of PEOPLE.slice(1)) {
    const personEmail = `${short}@${DOMAIN}`
    const invited = await api(owner, '/api/ruangtim/invitations', 'POST', { text: `${name} <${personEmail}>`, role })
    const token = new URL(invited.created[0].link).pathname.split('/').pop()
    await api(null, `/api/ruangtim/gabung/${token}`, 'POST', { fullName: name, password: PASSWORD })
    const cookie = await login(personEmail)
    const me = await api({ cookie }, '/api/ruangtim/me')
    people[name] = { id: me.id, name, cookie, email: personEmail }
  }
  // One invitation still open, as a real company would have.
  await api(p('ade'), '/api/ruangtim/invitations', 'POST', { text: 'Rudi Setiawan <rudi@karyabangun.test>', role: 'member' })
  await api(p('dewi'), '/api/ruangtim/me', 'PATCH', { status: 'Survei lapangan sampai Rabu' })
}

// ---- Rooms and boards ----

async function room(owner, name, kind, template, description, members) {
  const { id } = await api(owner, '/api/ruangtim/rooms', 'POST', { name, kind, template, description, memberIds: ids(...members) })
  const board = await api(owner, `/api/ruangtim/rooms/${id}/board`)
  const lists = Object.fromEntries(board.lists.map(list => [list.name, list.id]))
  const types = Object.fromEntries(board.lists.map(list => [list.name, list.completeType]))
  const info = await api(owner, `/api/ruangtim/rooms/${id}`)
  return { id, lists, types, labels: {}, conversationId: info.conversationId, owner }
}

async function labels(target, entries) {
  for (const [name, color] of entries) target.labels[name] = (await api(target.owner, `/api/ruangtim/rooms/${target.id}/labels`, 'POST', { name, color })).id
}

/** Every card made, for the backdate call and the expected report numbers. */
const history = []

/**
 * A card: created by `by` in the first list, then moved stage by stage to `list` (so the move history is real).
 * `checklist`: [name, [[item, assignee?, done?, dueDays?]]]; `comments`: [[who, text, replyToPrevious?]].
 * History (see `timesOf`): `since` is the day it was created, `moved` the day of its last move, `late` the days after
 * its due date it was finished (negative: early; default -1), `now: true` keeps it as made today.
 */
async function card(target, spec) {
  const by = p(spec.by)
  const listNames = Object.keys(target.lists)
  const { id } = await api(by, '/api/ruangtim/cards', 'POST', { listId: target.lists[listNames[0]], name: spec.name, memberIds: ids(...(spec.members ?? [])) })
  const change = {}
  if (spec.note) change.description = doc(...spec.note)
  if (spec.start !== undefined) change.startAt = at(...[].concat(spec.start))
  if (spec.due !== undefined) change.dueAt = at(...[].concat(spec.due))
  if (spec.labels) change.labelIds = spec.labels.map(label => target.labels[label])
  if (spec.workload) change.workload = { value: spec.workload[0], unit: spec.workload[1] }
  if (Object.keys(change).length) await api(by, `/api/ruangtim/cards/${id}`, 'PATCH', change)
  const ticked = []
  for (const [name, items] of spec.checklists ?? []) {
    const checklist = await api(by, `/api/ruangtim/cards/${id}/checklists`, 'POST', { name })
    for (const [itemName, assignee, done, dueDays] of items) {
      const item = await api(by, `/api/ruangtim/checklists/${checklist.id}/items`, 'POST', { name: itemName })
      const itemChange = {}
      if (assignee) itemChange.memberIds = ids(assignee)
      if (dueDays !== undefined) itemChange.dueAt = at(dueDays)
      if (Object.keys(itemChange).length) await api(by, `/api/ruangtim/checklist-items/${item.id}`, 'PATCH', itemChange)
      if (done) {
        await api(assignee ? p(assignee) : by, `/api/ruangtim/checklist-items/${item.id}`, 'PATCH', { completed: true })
        ticked.push(item.id)
      }
    }
  }
  // Move through the board up to the target list, by whoever is working on it.
  const mover = p(spec.mover ?? spec.members?.[0] ?? spec.by)
  const targetIndex = listNames.indexOf(spec.list ?? listNames[0])
  if (targetIndex < 0) throw new Error(`no list "${spec.list}"`)
  const path = spec.direct ? [targetIndex] : listNames.map((_, index) => index).filter(index => index > 0 && index <= targetIndex && target.lists[listNames[index]])
  for (const index of path) {
    if (index === 0) continue
    await api(mover, `/api/ruangtim/cards/${id}/move`, 'POST', { listId: target.lists[listNames[index]], index: null })
  }
  let last = null
  const comments = []
  for (const [who, text, reply] of spec.comments ?? []) {
    const created = await api(p(who), `/api/ruangtim/cards/${id}/comments`, 'POST', { content: doc(text), parentId: reply ? last : null })
    if (!reply) last = created.id
    comments.push(created.id)
  }
  for (const [who, emoji] of spec.cheers ?? []) await api(p(who), '/api/ruangtim/cheers', 'POST', { targetType: 'card', targetId: id, content: emoji })
  for (const who of spec.seenBy ?? []) await api(p(who), `/api/ruangtim/cards/${id}/seen`, 'POST', {})
  if (spec.image) await upload(by, 'card', id, spec.image, 'image/png', PNG)
  if (spec.secret) await api(by, `/api/ruangtim/cards/${id}`, 'PATCH', { secret: true })
  const types = [listNames[0], ...path.filter(index => index > 0).map(index => listNames[index])].map(name => target.types[name])
  history.push({
    id, spec, types, ticked, comments, dueAt: change.dueAt ?? null,
    owners: spec.members?.length ? ids(...spec.members) : [by.id],
  })
  return id
}

// ---- History ----

const NOW = Date.now()
const HOUR = 3_600_000
const past = time => Math.min(time, NOW - 2 * 60_000)

/** The card's move times (the first is its creation), spread from `since` to `moved`; null to leave it as made. */
function timesOf(entry) {
  const { spec, id } = entry
  if (spec.now) return null
  const dueDay = spec.due === undefined ? undefined : [].concat(spec.due)[0]
  const type = entry.types.at(-1)
  const since = spec.since ?? Math.min(dueDay ?? 0, 0) - 5 - (id % 4)
  let moved = spec.moved
  if (moved === undefined) {
    if (type === 'done') moved = (dueDay ?? since + 3) + (spec.late ?? -1)
    else if (type === 'blocked') moved = since + 1
    else moved = since + Math.max(1, Math.round(-since / 2))
  }
  moved = Math.max(since, Math.min(moved, 0))
  const last = past(at(moved, 15, id % 50))
  const created = Math.min(past(at(since, 9, id % 50)), last - (entry.types.length > 1 ? HOUR : 0))
  const count = entry.types.length
  return Array.from({ length: count }, (_, index) => count === 1 ? created : Math.round(created + (last - created) * index / (count - 1)))
}

/** Moves every card's history back (dev route) and answers the expected Laporan Kinerja numbers per person. */
async function backdateCards() {
  const cards = []
  const items = []
  const comments = []
  for (const entry of history) {
    const times = timesOf(entry)
    entry.times = times ?? [NOW]
    if (!times) continue
    cards.push({ id: entry.id, at: times })
    const [created, last] = [times[0], times.at(-1)]
    entry.ticked.forEach((item, index) => items.push({ id: item, completedAt: Math.round(created + (last - created) * (index + 1) / (entry.ticked.length + 1)) }))
    const end = NOW - 5 * 60_000
    entry.comments.forEach((comment, index) => comments.push({ id: comment, createdAt: Math.round(last + (end - last) * (index + 1) / (entry.comments.length + 1)) }))
  }
  await api(p('rina'), '/api/admin/ruangtim/dev/backdate', 'POST', { cards, items, comments })
  return cards.length
}

/**
 * The numbers Laporan Kinerja should show for the last 30 days, today included (SPEC "Laporan Kinerja"): a card counts for its members
 * (or its creator when it has none); Selesai = finished within the period; Terlambat / Dikerjakan / Belum = not
 * finished, due before the end / due later / no due date; cancelled (Batal, Ditolak) is listed but not scored.
 */
function expectedReport() {
  const from = at(-29, 0, 0) // whole days: from midnight 29 days ago, judged now (Laporan Kinerja's "30 hari terakhir")
  const rows = new Map()
  for (const entry of history) {
    const type = entry.types.at(-1)
    // When it entered its final kind of list (complete_set_at).
    let setAt = null
    entry.types.forEach((kind, index) => { if (index === 0 || kind !== entry.types[index - 1]) setAt = kind === 'todo' ? null : entry.times[index] })
    for (const owner of entry.owners) {
      const row = rows.get(owner) ?? { S: 0, T: 0, D: 0, B: 0, X: 0, late: 0 }
      rows.set(owner, row)
      if (type === 'blocked') row.X++
      else if (type === 'done') {
        if (setAt >= from && setAt < NOW) { row.S++; if (entry.dueAt !== null && setAt > entry.dueAt) row.late++ }
      } else if (entry.dueAt === null) row.B++
      else if (entry.dueAt < NOW) row.T++ // created before now, so every card counts
      else row.D++
    }
  }
  return rows
}

function printReport(rows) {
  console.log(`\nLaporan Kinerja yang diharapkan, 30 hari terakhir (${new Date(at(-29, 12)).toISOString().slice(0, 10)} s.d. hari ini; sebelum salinan tugas berulang dibuat penjadwal):`)
  console.log(`  ${'Nama'.padEnd(16)} Selesai Terlambat Dikerjakan Belum Batal  Skor  Penilaian  (selesai lewat tenggat)`)
  for (const [name] of PEOPLE) {
    const row = rows.get(people[name].id)
    if (!row) continue
    const total = row.S + row.T + row.D + row.B
    const score = (3 * row.S + row.D - 2 * row.T) / Math.max(1, total)
    const rating = total < 3 ? 'Belum cukup data' : score >= 1.5 ? 'Bagus' : score >= 0.5 ? 'Cukup' : 'Kurang'
    console.log(`  ${name.padEnd(16)} ${String(row.S).padStart(7)} ${String(row.T).padStart(9)} ${String(row.D).padStart(10)} ${String(row.B).padStart(5)} ${String(row.X).padStart(5)} ${score.toFixed(2).padStart(5)}  ${rating.padEnd(10)} ${row.late}`)
  }
}

// ---- Chats, announcements, documents ----

async function chat(conversationId, lines) {
  const sent = []
  for (const [who, text, extra = {}] of lines) {
    const mentions = (text.match(/@([A-Z][a-z]+ [A-Z][a-z]+)/g) ?? []).map(match => people[match.slice(1)]?.id).filter(Boolean)
    const replyToId = extra.reply !== undefined ? sent[extra.reply] : null
    const { id } = await api(p(who), `/api/ruangtim/conversations/${conversationId}/messages`, 'POST', { text, replyToId, mentions })
    sent.push(id)
    for (const [cheerer, emoji] of extra.cheers ?? []) await api(p(cheerer), '/api/ruangtim/cheers', 'POST', { targetType: 'message', targetId: id, content: emoji })
  }
  return sent
}
const readAll = async (who, conversationId, messageId) => api(p(who), `/api/ruangtim/conversations/${conversationId}/read`, 'POST', { messageId })

async function direct(a, b, lines) {
  const { id } = await api(p(a), '/api/ruangtim/conversations', 'POST', { userId: p(b).id })
  return { id, sent: await chat(id, lines) }
}

async function post(by, roomId, title, body, extra = {}) {
  const { id } = await api(p(by), '/api/ruangtim/posts', 'POST', { roomId, title, body: doc(...body), ...extra })
  return id
}

// ---- The company ----

async function main() {
  const reachable = await fetch(BASE).catch(() => null)
  if (!reachable) { console.error(`Dev server tidak bisa dihubungi di ${BASE}. Jalankan \`bun run dev\` dulu.`); process.exit(1) }
  console.log(`Seeding ${BASE} …`)
  await setupPeople()
  console.log(`  ${Object.keys(people).length} orang`)

  const hq = (await api(p('rina'), '/api/ruangtim/rooms')).find(room => room.kind === 'hq')
  const hqRoom = await api(p('rina'), `/api/ruangtim/rooms/${hq.id}`)

  // Rooms: two teams, two running client projects, one finished project (archived at the end).
  const desain = await room(p('mira'), 'Tim Desain', 'team', 'daily', 'Desain interior, gambar kerja, dan visual untuk semua proyek.', ['sinta', 'dewi', 'lestari'])
  const keuangan = await room(p('fajar'), 'Keuangan & Pengadaan', 'team', 'approval', 'Pengajuan anggaran, pembelian material, cuti, dan reimburse.', ['ade', 'yusuf', 'koko', 'budi', 'lestari'])
  const sari = await room(p('mira'), 'Renovasi Rumah Bu Sari', 'project', 'client', 'Renovasi dapur dan ruang keluarga, Jl. Kenanga 12, Depok. Target serah terima akhir bulan depan.', ['koko', 'budi', 'yusuf', 'sinta'])
  const sinar = await room(p('fajar'), 'Kantor PT Sinar Jaya', 'project', 'client', 'Fit-out kantor 240 m² lantai 7, Gedung Graha Mandiri, Jakarta Selatan.', ['koko', 'dewi', 'budi', 'lestari'])
  const kafe = await room(p('mira'), 'Kafe Kopi Senja', 'project', 'client', 'Interior kafe 60 kursi di Bintaro. Sudah diserahterimakan.', ['sinta', 'budi'])
  await api(p('mira'), `/api/ruangtim/rooms/${sari.id}/members/${p('budi').id}`, 'PATCH', { role: 'contributor' }) // Budi leads the site crew here
  for (const short of ['rina', 'mira']) await api(p(short), '/api/ruangtim/me/prefs', 'PATCH', { favorite: { roomId: sari.id, on: true } })
  await api(p('fajar'), '/api/ruangtim/me/prefs', 'PATCH', { favorite: { roomId: sinar.id, on: true } })
  console.log('  6 ruang')

  await labels(desain, [['Revisi', 'red'], ['Gambar kerja', 'blue'], ['Moodboard', 'purple'], ['Render 3D', 'teal']])
  await labels(keuangan, [['Material', 'orange'], ['Reimburse', 'yellow'], ['Vendor', 'blue'], ['Mendesak', 'red']])
  await labels(sari, [['Dapur', 'orange'], ['Ruang keluarga', 'green'], ['Listrik', 'yellow'], ['Klien', 'purple'], ['Mendesak', 'red']])
  await labels(sinar, [['Partisi', 'blue'], ['MEP', 'yellow'], ['Furnitur', 'green'], ['Klien', 'purple']])
  await labels(kafe, [['Bar', 'orange'], ['Area duduk', 'green']])

  // ---- Renovasi Rumah Bu Sari: every stage, some late ----
  await card(sari, {
    name: 'Survei & ukur ulang dapur', by: 'mira', members: ['yusuf'], list: 'Selesai', labels: ['Dapur'], due: [-20, 12],
    note: ['Ukur ulang dinding, posisi kran, dan titik listrik. Foto semua sudut.'],
    checklists: [['Survei', [['Ukur dimensi ruangan', 'yusuf', true], ['Foto kondisi eksisting', 'yusuf', true], ['Cek jalur pipa air', 'yusuf', true]]]],
    comments: [['yusuf', 'Sudah selesai, foto ada di lampiran. Dinding sisi timur agak miring 2 cm.'], ['mira', 'Oke, nanti @{Sinta Maharani} sesuaikan di gambar kerja.', true]],
    image: 'foto-dapur-eksisting.png', cheers: [['mira', '👍']],
  })
  await card(sari, {
    name: 'Gambar kerja kitchen set', by: 'mira', members: ['sinta'], list: 'Selesai', labels: ['Dapur'], due: [-12], workload: [3, 'day'], late: 2,
    note: ['Kitchen set L, HPL putih doff, top table granit hitam. Tinggi meja 85 cm sesuai permintaan Bu Sari.'],
    comments: [['sinta', 'Revisi ke-2 sudah dikirim ke klien dan disetujui.'], ['koko', 'Mantap, langsung saya hitung kebutuhan materialnya.']],
    cheers: [['mira', '🎉'], ['koko', '👏']],
  })
  await card(sari, {
    name: 'RAB renovasi dapur & ruang keluarga', by: 'mira', members: ['koko'], list: 'Anggaran & approval', labels: ['Klien', 'Mendesak'], due: [-2, 17],
    note: ['RAB rinci per pekerjaan. Bu Sari minta dua opsi: granit lokal dan granit impor.', ['Opsi A: granit lokal, total ±Rp 86 juta', 'Opsi B: granit impor, total ±Rp 104 juta']],
    checklists: [['RAB', [['Hitung volume pekerjaan', 'koko', true], ['Minta harga 3 vendor granit', 'koko', true], ['Susun opsi A dan B', 'koko', false, -2], ['Kirim ke Bu Sari', 'mira', false, -1]]]],
    comments: [['mira', '@{Koko Wijaya} RAB-nya sudah lewat tenggat, Bu Sari tanya terus. Bisa kirim hari ini?'], ['koko', 'Siap Bu, sore ini saya kirim. Tinggal harga granit impor.', true]],
  })
  await card(sari, {
    name: 'Pilih keramik lantai ruang keluarga', by: 'sinta', members: ['sinta'], list: 'Desain & konsep', labels: ['Ruang keluarga', 'Klien'], due: [0, 15],
    note: ['Tiga pilihan keramik 60×60 tone kayu terang. Jadwalkan Bu Sari datang ke showroom.'],
    comments: [['sinta', 'Bu Sari bisa ke showroom hari ini jam 2 siang.']],
  })
  await card(sari, {
    name: 'Pesan granit top table', by: 'koko', members: ['koko', 'yusuf'], list: 'Pengadaan', labels: ['Dapur'], due: [3], start: [1, 9],
    checklists: [['Pengadaan', [['Konfirmasi ukuran ke vendor', 'koko', false, 1], ['Bayar DP 50%', 'koko', false, 2]]]],
  })
  await card(sari, {
    name: 'Bongkar keramik dapur lama', by: 'budi', members: ['budi', 'yusuf'], list: 'Pelaksanaan lapangan', labels: ['Dapur'], due: [-1, 16], start: [-3, 8],
    note: ['Puing dibuang ke kontainer depan rumah. Jam kerja 08.00–16.00, tidak boleh kerja hari Minggu.'],
    checklists: [['Pekerjaan', [['Pasang pelindung furnitur', 'budi', true], ['Bongkar keramik dinding', 'yusuf', true], ['Bongkar keramik lantai', 'yusuf', false], ['Angkut puing', 'budi', false]]]],
    comments: [['budi', 'Lantai ternyata dua lapis keramik, butuh 1 hari tambahan.'], ['mira', 'Oke, saya kabari Bu Sari. Tolong foto kondisinya.', true]],
  })
  await card(sari, {
    name: 'Tarik jalur listrik baru untuk kompor induksi', by: 'mira', members: ['budi'], list: 'Antrean', labels: ['Listrik', 'Dapur'], due: [6],
    note: ['Kompor induksi 2 tungku butuh jalur sendiri 20 A. Koordinasi dengan @{Yusuf Hidayat} untuk MCB.'],
  })
  await card(sari, { name: 'Cat ulang ruang keluarga', by: 'mira', members: ['yusuf'], list: 'Antrean', labels: ['Ruang keluarga'], due: [14], workload: [2, 'day'] })
  await card(sari, { name: 'Pasang lampu gantung ruang makan', by: 'sinta', list: 'Antrean', due: [18] })
  await card(sari, {
    name: 'Serah terima & dokumentasi akhir', by: 'mira', members: ['mira'], list: 'Antrean', labels: ['Klien'], due: [32, 10],
    checklists: [['Serah terima', [['Cek kebersihan', 'budi'], ['Foto after', 'sinta'], ['BAST ditandatangani', 'mira']]]],
  })

  // ---- Kantor PT Sinar Jaya ----
  await card(sinar, {
    name: 'Layout final & persetujuan klien', by: 'fajar', members: ['dewi'], list: 'Selesai', labels: ['Klien'], due: [-15],
    comments: [['dewi', 'Layout v3 disetujui Pak Hendra via email.']], cheers: [['fajar', '🎉']],
  })
  await card(sinar, {
    name: 'Partisi gypsum ruang meeting', by: 'fajar', members: ['koko', 'budi'], list: 'Pelaksanaan lapangan', labels: ['Partisi'], due: [2], start: [-2, 8],
    checklists: [['Partisi', [['Rangka hollow', 'budi', true], ['Pasang papan gypsum', 'budi', false, 1], ['Compound & amplas', 'budi', false, 2]]]],
  })
  await card(sinar, {
    name: 'Koordinasi MEP dengan pengelola gedung', by: 'fajar', members: ['fajar'], list: 'Anggaran & approval', labels: ['MEP'], due: [-3],
    note: ['Pengelola gedung wajib menyetujui gambar MEP sebelum pekerjaan sprinkler dan AC.'],
    comments: [['fajar', 'Sudah dua kali email, belum ada jawaban dari building management.'], ['koko', 'Saya coba telepon Pak Agus besok pagi.', true]],
  })
  await card(sinar, { name: 'Pengadaan meja kerja 32 unit', by: 'fajar', members: ['lestari'], list: 'Pengadaan', labels: ['Furnitur'], due: [9], workload: [32, 'point'] })
  await card(sinar, { name: 'Render 3D area lobby', by: 'dewi', members: ['dewi'], list: 'Desain & konsep', labels: ['Klien'], due: [0, 17] })
  await card(sinar, { name: 'Pasang karpet tile ruang kerja', by: 'fajar', list: 'Antrean', due: [20] })
  await card(sinar, {
    name: 'Negosiasi denda keterlambatan', by: 'fajar', members: ['fajar'], list: 'Antrean', labels: ['Klien'], due: [4], secret: true,
    note: ['Hanya untuk Fajar dan Pengelolaan: klien menyinggung klausul denda 0,1%/hari di kontrak.'],
  })

  // ---- Tim Desain ----
  await card(desain, { name: 'Moodboard kafe baru di Kemang', by: 'mira', members: ['lestari'], list: 'Dikerjakan', labels: ['Moodboard'], due: [1] })
  await card(desain, { name: 'Revisi render kamar tidur Bu Sari', by: 'sinta', members: ['sinta'], list: 'Antrean', labels: ['Revisi', 'Render 3D'], due: [5] })
  await card(desain, {
    name: 'Template gambar kerja standar', by: 'mira', members: ['sinta', 'dewi'], list: 'Dikerjakan', labels: ['Gambar kerja'], due: [10],
    checklists: [['Isi template', [['Kop & legenda', 'dewi', true], ['Detail kitchen set', 'sinta', false], ['Detail plafon', 'dewi', false]]]],
  })
  await card(desain, { name: 'Portofolio proyek 2026 untuk website', by: 'mira', members: ['lestari'], list: 'Selesai', due: [-5], late: 2 })
  await card(desain, { name: 'Coba plugin render baru', by: 'dewi', list: 'Batal', direct: true })

  // ---- Keuangan & Pengadaan: approvals ----
  await card(keuangan, { name: 'Reimburse bensin survei Depok – Yusuf', by: 'yusuf', members: ['yusuf'], list: 'Disetujui', labels: ['Reimburse'], due: [-6], mover: 'fajar' })
  await card(keuangan, {
    name: 'Pembelian granit Bu Sari Rp 18,4 jt', by: 'koko', members: ['koko'], list: 'Review atasan', labels: ['Material', 'Mendesak'], due: [1], mover: 'fajar',
    comments: [['koko', 'Penawaran 3 vendor terlampir, saya rekomendasikan CV Batu Indah.'], ['fajar', 'Saya cek dulu, @{Ade Kurniawan} tolong pastikan arus kas minggu ini cukup.', true]],
  })
  await card(keuangan, { name: 'Pengajuan alat potong keramik baru', by: 'budi', members: ['budi'], list: 'Pengajuan', labels: ['Material'], due: [7] })
  await card(keuangan, { name: 'Cuti Lestari 2–4 Desember', by: 'lestari', members: ['lestari'], list: 'Review HR/Finance', mover: 'fajar' })
  await card(keuangan, { name: 'Sewa scaffolding 2 bulan', by: 'koko', members: ['koko'], list: 'Ditolak', labels: ['Vendor'], direct: true, mover: 'fajar',
    comments: [['fajar', 'Lebih murah beli bekas, ajukan ulang dengan opsi beli.']] })

  // ---- Kafe Kopi Senja: finished ----
  await card(kafe, { name: 'Bar counter kayu jati', by: 'mira', members: ['sinta'], list: 'Selesai', labels: ['Bar'], due: [-40] })
  await card(kafe, { name: 'Kursi & meja area outdoor', by: 'mira', members: ['budi'], list: 'Selesai', labels: ['Area duduk'], due: [-35] })

  // ---- The past month: finished on time, late, still open, cancelled ----
  // [room, name, member, created (days ago), due (days ago or null), outcome: days after the due date it was finished
  // (negative: early), 'open' (in the second list), or 'batal' (cancelled)]
  const PAST = [
    [desain, 'Moodboard rumah Pak Hadi', 'lestari', -33, -27, -1],
    [desain, 'Render ruang tamu Pak Hadi', 'dewi', -31, -24, 2],
    [desain, 'Gambar kerja lemari built-in', 'sinta', -29, -22, -2],
    [desain, 'Revisi denah kafe Kemang', 'sinta', -20, -15, 4],
    [desain, 'Katalog material HPL 2026', 'lestari', -18, -12, 0],
    [desain, 'Render kamar anak Bu Sari', 'dewi', -16, -9, -1],
    [desain, 'Detail plafon drop ceiling', 'dewi', -14, -6, 'open'],
    [desain, 'Presentasi konsep kafe Kemang', 'lestari', -10, -3, 'open'],
    [desain, 'Arsip gambar proyek 2025', 'sinta', -25, null, 'open'],
    [desain, 'Survei referensi lampu gantung', 'dewi', -22, -18, 'batal'],
    [sari, 'Bongkar plafon ruang keluarga', 'budi', -26, -21, 1],
    [sari, 'Pasang rangka kitchen set', 'yusuf', -19, -13, 3],
    [sari, 'Instalasi pipa air bersih dapur', 'yusuf', -24, -17, -1],
    [sari, 'Pengecoran meja beton dapur', 'budi', -15, -10, 5],
    [sari, 'Belanja material minggu kedua', 'koko', -23, -19, 0],
    [sari, 'Cek ulang ukuran jendela', 'koko', -12, -7, 'open'],
    [sinar, 'Bongkar partisi lama lantai 7', 'budi', -34, -28, -2],
    [sinar, 'Pengukuran ulang area kerja', 'dewi', -30, -26, 1],
    [sinar, 'Kurasi sampel karpet', 'lestari', -21, -14, 6],
    [sinar, 'Gambar MEP revisi 1', 'koko', -27, -20, 2],
    [sinar, 'Mock-up meja kerja', 'lestari', -9, -4, 'open'],
    [keuangan, 'Reimburse tol survei Sinar Jaya – Yusuf', 'yusuf', -28, -25, -1],
    [keuangan, 'Pembelian gerinda besar', 'budi', -20, -16, 2],
    [keuangan, 'Kasbon proyek Sinar Jaya', 'koko', -17, -14, -1],
    [keuangan, 'Rekap biaya proyek bulan lalu', 'ade', -32, -26, 1],
  ]
  for (const [target, name, member, since, due, outcome] of PAST) {
    const names = Object.keys(target.lists)
    const list = outcome === 'open' ? names[1] : outcome === 'batal' ? names.find(n => target.types[n] === 'blocked') : names.find(n => target.types[n] === 'done')
    await card(target, {
      name, by: target === sinar || target === keuangan ? 'fajar' : 'mira', members: [member], list, since, direct: outcome === 'batal',
      ...(due === null ? {} : { due: [due, 17] }), ...(typeof outcome === 'number' ? { late: outcome } : {}),
      mover: target === keuangan ? 'fajar' : member,
    })
  }
  const backdated = await backdateCards()
  console.log(`  kartu, ceklis, komentar (${history.length} kartu, ${backdated} dimundurkan sampai 34 hari)`)

  // ---- Chats ----
  const sariChat = await chat(sari.conversationId, [
    ['mira', 'Pagi tim, hari ini fokus bongkar lantai dapur ya. Bu Sari datang jam 2 lihat keramik.'],
    ['budi', 'Siap Bu. Kontainer puing baru datang jam 10.'],
    ['yusuf', 'Saya bawa bor bobok tambahan, lantainya dua lapis.', { reply: 1 }],
    ['koko', '@Mira Lestari RAB opsi B saya kirim sore ini, tinggal harga granit impor.'],
    ['mira', 'Oke Ko, makasih. Jangan lewat jam 5 ya, Bu Sari mau diskusi malam ini.', { reply: 3, cheers: [['koko', '🙏']] }],
    ['sinta', 'Sampel keramik sudah saya taruh di mobil, 3 pilihan.', { cheers: [['mira', '👍'], ['budi', '👍']] }],
    ['budi', 'Bu, ternyata ada pipa air di bawah keramik lantai dekat jendela. Aman, tidak bocor.'],
  ])
  await readAll('mira', sari.conversationId, sariChat.at(-1))
  await readAll('koko', sari.conversationId, sariChat[4])
  const sinarChat = await chat(sinar.conversationId, [
    ['fajar', 'Tim, building management minta pekerjaan berisik hanya setelah jam 6 sore mulai minggu depan.'],
    ['budi', 'Berarti partisi harus dikebut minggu ini Pak.'],
    ['dewi', 'Render lobby saya selesaikan hari ini, besok pagi bisa presentasi ke Pak Hendra.', { cheers: [['fajar', '💪']] }],
    ['lestari', 'Vendor meja minta konfirmasi warna HPL paling lambat Jumat.'],
  ])
  await readAll('fajar', sinar.conversationId, sinarChat.at(-1))
  await chat(desain.conversationId, [
    ['sinta', 'Ada yang punya file blok furnitur IKEA terbaru?'],
    ['dewi', 'Ada di Dokumen & File, folder Aset.', { reply: 0, cheers: [['sinta', '🙏']] }],
    ['mira', 'Reminder: review desain mingguan Kamis jam 10.'],
  ])
  const hqChat = await chat(hqRoom.conversationId, [
    ['rina', 'Selamat pagi semua! Proyek Kafe Kopi Senja sudah serah terima kemarin. Terima kasih tim 🙌', { cheers: [['mira', '🎉'], ['sinta', '🎉'], ['budi', '👏'], ['fajar', '👏']] }],
    ['ade', 'Gaji bulan ini ditransfer tanggal 25 ya.'],
    ['budi', 'Siap Pak, terima kasih.', { reply: 1 }],
  ])
  for (const short of ['rina', 'ade', 'mira', 'fajar']) await readAll(short, hqRoom.conversationId, hqChat.at(-1))

  await direct('dewi', 'fajar', [
    ['dewi', 'Pak, saya izin datang siang besok, antar anak ke dokter.'],
    ['fajar', 'Iya Dew, nggak apa-apa. Render lobby aman?'],
    ['dewi', 'Aman Pak, malam ini saya selesaikan.'],
  ])
  await direct('mira', 'koko', [['mira', 'Ko, Bu Sari agak kecewa RAB telat. Besok kita telepon bareng ya jam 9.']])
  await direct('budi', 'yusuf', [['budi', 'Suf, besok bawa gerinda yang besar ya.'], ['yusuf', 'Siap bang.']])
  console.log('  chat dan pesan pribadi')

  // ---- Announcements ----
  await post('rina', hqRoom.id, 'Libur Natal & Tahun Baru', [
    'Kantor libur tanggal 24–26 Desember dan 31 Desember–1 Januari.',
    'Pekerjaan lapangan yang mendesak dikoordinasikan dengan manajer proyek masing-masing.',
  ], { close: { kind: 'date', at: at(45) } })
  const k3 = await post('ade', hqRoom.id, 'Wajib APD di semua lokasi proyek', [
    'Mulai minggu ini helm, sepatu safety, dan rompi wajib dipakai di lokasi. Yang belum punya, ambil di gudang dan catat di buku inventaris.',
    'Penanggung jawab lapangan: @{Budi Santoso}.',
  ])
  for (const short of ['budi', 'yusuf', 'koko', 'mira']) {
    await api(p(short), `/api/ruangtim/posts/${k3}/read`, 'POST', {})
    await api(p(short), '/api/ruangtim/cheers', 'POST', { targetType: 'post', targetId: k3, content: '👍' })
  }
  await api(p('budi'), `/api/ruangtim/posts/${k3}/comments`, 'POST', { content: doc('Stok helm tinggal 4, sudah saya ajukan pembelian 10 lagi.') })
  await post('mira', sari.id, 'Jadwal kerja selama renovasi', [
    'Bu Sari minta pekerjaan berisik hanya jam 08.00–16.00, Senin–Sabtu. Tidak ada pekerjaan hari Minggu.',
  ], { close: { kind: 'days', days: 40 } })
  await post('fajar', sinar.id, 'Isu: persetujuan MEP dari pengelola gedung', [
    'Pekerjaan sprinkler dan AC tertahan sampai gambar MEP disetujui building management. Target selesai sebelum Jumat.',
  ], { close: { kind: 'days', days: 5 } })
  await post('fajar', keuangan.id, 'Batas pengajuan reimburse bulan ini', ['Pengajuan reimburse paling lambat tanggal 20, lengkap dengan foto nota.'],
    { recipientIds: ids('yusuf', 'koko', 'ade') })
  console.log('  pengumuman')

  // ---- Documents and files ----
  const sop = (await api(p('ade'), '/api/ruangtim/folders', 'POST', { roomId: hqRoom.id, name: 'SOP' })).id
  await api(p('ade'), '/api/ruangtim/docs', 'POST', { roomId: hqRoom.id, folderId: sop, title: 'SOP Pengadaan Material', body: doc(
    'Berlaku untuk semua pembelian material di atas Rp 2 juta.',
    ['Minta penawaran minimal 3 vendor', 'Ajukan di ruang Keuangan & Pengadaan dengan lampiran penawaran', 'Pembelian setelah disetujui manajer dan finance', 'Simpan nota di Dokumen & File proyek'],
  ) })
  const k3Doc = (await api(p('ade'), '/api/ruangtim/docs', 'POST', { roomId: hqRoom.id, folderId: sop, title: 'Panduan K3 Lapangan', body: doc('APD wajib: helm, sepatu safety, rompi.') })).id
  await api(p('ade'), `/api/ruangtim/docs/${k3Doc}`, 'PATCH', { body: doc('APD wajib: helm, sepatu safety, rompi.', 'Pekerjaan di ketinggian di atas 2 m wajib memakai full body harness.', 'Kotak P3K ada di setiap lokasi proyek.') })
  for (const short of ['budi', 'yusuf']) await api(p(short), `/api/ruangtim/docs/${k3Doc}/seen`, 'POST', {})
  await upload(p('ade'), 'folder', sop, 'Formulir-Pengajuan-Pembelian.pdf', 'application/pdf', pdf('Formulir Pengajuan Pembelian'))
  await api(p('rina'), '/api/ruangtim/docs', 'POST', { roomId: hqRoom.id, title: 'Profil perusahaan', body: doc('CV Karya Bangun Nusantara: kontraktor interior dan renovasi untuk rumah tinggal, kantor, dan F&B sejak 2015.') })

  const kontrak = (await api(p('mira'), '/api/ruangtim/folders', 'POST', { roomId: sari.id, name: 'Kontrak & Penawaran' })).id
  await upload(p('mira'), 'folder', kontrak, 'SPK-Renovasi-Bu-Sari.pdf', 'application/pdf', pdf('SPK Renovasi Rumah Bu Sari'))
  await upload(p('koko'), 'folder', kontrak, 'Penawaran-Granit-CV-Batu-Indah.pdf', 'application/pdf', pdf('Penawaran Granit'))
  const notulen = (await api(p('mira'), '/api/ruangtim/docs', 'POST', { roomId: sari.id, title: 'Notulen kickoff dengan Bu Sari', body: doc(
    'Hadir: Bu Sari, Mira, Sinta, Koko.',
    ['Dapur: kitchen set L, kompor induksi', 'Ruang keluarga: keramik tone kayu, cat ulang', 'Anggaran maksimal Rp 110 juta', 'Target selesai akhir bulan depan'],
  ) })).id
  await api(p('sinta'), `/api/ruangtim/docs/${notulen}/comments`, 'POST', { content: doc('Tambahan: Bu Sari ingin lampu gantung di atas meja makan.') })
  const foto = (await api(p('budi'), '/api/ruangtim/folders', 'POST', { roomId: sari.id, name: 'Foto progres' })).id
  await upload(p('budi'), 'folder', foto, 'progres-bongkar-dapur.png', 'image/png', PNG)
  const aset = (await api(p('dewi'), '/api/ruangtim/folders', 'POST', { roomId: desain.id, name: 'Aset' })).id
  await upload(p('dewi'), 'folder', aset, 'Blok-furnitur-2026.pdf', 'application/pdf', pdf('Blok furnitur 2026'))
  await api(p('fajar'), '/api/ruangtim/docs', 'POST', { roomId: sinar.id, title: 'Daftar kontak pengelola gedung', body: doc('Pak Agus (building management), ext. 701.', 'Satpam lobby: ext. 100.') })
  console.log('  dokumen dan berkas')

  // ---- Jadwal ----
  const weekdayOf = days => (new Date(at(days, 12)).getUTCDay() + 6) % 7 // Monday 0 … Sunday 6, in Jakarta
  const dayKeyOf = days => new Date(at(days, 12)).toISOString().slice(0, 10)
  const nextWeekday = target => { for (let days = 0; days < 7; days++) if (weekdayOf(days) === target) return days; return 0 }
  const event = (by, body) => api(p(by), '/api/ruangtim/events', 'POST', body)
  const monday = nextWeekday(0)
  await event('rina', { roomId: hqRoom.id, title: 'Briefing Senin pagi', startsAt: at(monday - 7, 8, 30), endsAt: at(monday - 7, 9), repeat: { freq: 'weekly', days: [0], until: null, count: null },
    reminderMinutes: 10, location: 'Ruang rapat lt. 2', notes: doc('Agenda: progres proyek, kendala, rencana minggu ini. Maksimal 30 menit.') })
  const thursday = nextWeekday(3) - 7
  const progress = (await event('mira', { roomId: sari.id, title: 'Rapat progres dengan Bu Sari', startsAt: at(thursday, 10), endsAt: at(thursday, 11),
    repeat: { freq: 'weekly', days: [3], until: null, count: 8 }, reminderMinutes: 30, location: 'https://meet.google.com/abc-defg-hij',
    notes: doc('Bawa sampel material dan update RAB.') })).id
  await api(p('mira'), `/api/ruangtim/events/${progress}/comments?at=${at(thursday, 10)}`, 'POST', { content: doc('Rekap: Bu Sari setuju opsi A (granit lokal). Pemasangan kitchen set mundur seminggu.') })
  await api(p('koko'), `/api/ruangtim/events/${progress}/comments?at=${at(thursday, 10)}`, 'POST', { content: doc('Siap, jadwal pengadaan saya sesuaikan.') })
  await event('koko', { roomId: sari.id, title: 'Survei pemasangan granit', startsAt: at(2, 9), endsAt: at(2, 11), participantIds: ids('koko', 'yusuf', 'budi'), reminderMinutes: 60, location: 'Jl. Kenanga 12, Depok' })
  await event('fajar', { roomId: sinar.id, title: 'Presentasi layout ke PT Sinar Jaya', startsAt: at(0, 14), endsAt: at(0, 15, 30), reminderMinutes: 30, location: 'https://zoom.us/j/1234567890',
    notes: doc('Presentasi layout final dan jadwal fit-out. @{Dewi Anggraini} siapkan render.') })
  await event('ade', { roomId: hqRoom.id, title: 'Libur bersama kantor', startsAt: at(10, 0), endsAt: at(11, 0), allDay: true, reminderMinutes: 1440, notes: doc('Kantor tutup. Proyek lapangan menyesuaikan.') })
  await event('fajar', { roomId: keuangan.id, title: 'Evaluasi vendor granit', startsAt: at(4, 13), endsAt: at(4, 14), participantIds: ids('fajar', 'ade'), secret: true })
  console.log('  jadwal')

  // ---- Pertanyaan: the design team's daily one opens its first round in about two minutes ----
  const wib = new Date(Date.now() + TZ_OFFSET_HOURS * 3_600_000 + 2 * 60_000)
  const soon = `${String(wib.getUTCHours()).padStart(2, '0')}:${String(wib.getUTCMinutes()).padStart(2, '0')}`
  const daily = (await api(p('mira'), '/api/ruangtim/checkins', 'POST', { roomId: desain.id, question: 'Apa yang kamu kerjakan hari ini?', days: [...new Set([0, 1, 2, 3, 4, weekdayOf(0)])], time: soon })).id
  const field = (await api(p('mira'), '/api/ruangtim/checkins', 'POST', { roomId: sari.id, question: 'Ada kendala di lapangan hari ini?', days: [0, 1, 2, 3, 4, 5], time: '16:00', recipientIds: ids('koko', 'budi', 'yusuf') })).id
  // Three weeks of past rounds, before the scheduler opens the first real one (rounds are read in id order).
  const [hour, minute] = soon.split(':').map(Number)
  const pastRounds = (checkinId, days, time, firstDay, answerers, texts) => {
    const rounds = []
    for (let day = firstDay; day <= -1; day++) {
      if (!days.includes(weekdayOf(day))) continue
      const opensAt = at(day, ...time)
      const answers = answerers.flatMap((short, index) => (day * 7 + index * 3) % 5 === 0 ? [] // some days someone does not answer
        : [{ userId: p(short).id, text: texts[(-day + index * 4) % texts.length], createdAt: opensAt + (15 + index * 40) * 60_000 }])
      rounds.push({ checkinId, opensAt, answers })
    }
    return rounds
  }
  const rounds = [
    ...pastRounds(daily, [...new Set([0, 1, 2, 3, 4, weekdayOf(0)])], [hour, minute], -21, ['sinta', 'dewi', 'lestari'], [
      'Gambar kerja kitchen set, lalu revisi denah sesuai catatan klien.', 'Render 3D ruang keluarga Bu Sari.', 'Moodboard kafe Kemang dan cari referensi lampu.',
      'Detail plafon drop ceiling untuk Sinar Jaya.', 'Rapat review desain, lalu rapikan file gambar kerja.', 'Survei material HPL di showroom.',
      'Revisi render lobby sesuai masukan Pak Hendra.', 'Update template gambar kerja standar.',
    ]),
    ...pastRounds(field, [0, 1, 2, 3, 4, 5], [16, 0], -14, ['koko', 'budi', 'yusuf'], [
      'Aman, tidak ada kendala.', 'Material granit telat datang, pemasangan mundur besok.', 'Hujan deras siang, pekerjaan luar berhenti 2 jam.',
      'Tukang keramik kurang satu orang.', 'Listrik rumah sempat padam, sudah normal lagi.', 'Aman. Bongkar keramik sesuai jadwal.',
    ]),
  ]
  const added = await api(p('rina'), '/api/admin/ruangtim/dev/backdate', 'POST', { rounds })
  await api(p('fajar'), '/api/ruangtim/checkins', 'POST', { roomId: keuangan.id, question: 'Berapa total pengeluaran proyek minggu ini?', days: [4], time: '15:00', recipientIds: ids('ade', 'yusuf') })

  // ---- Ulangi ----
  const kas = await card(keuangan, { name: 'Rekap kas kecil', by: 'fajar', members: ['yusuf'], labels: ['Reimburse'], now: true, note: ['Cocokkan saldo kas kecil dengan nota minggu ini.'],
    checklists: [['Langkah', [['Kumpulkan nota', 'yusuf'], ['Hitung saldo', 'yusuf'], ['Foto buku kas', 'yusuf']]]] })
  const copy = { labels: true, members: true, checklists: true, items: true, itemMembers: true, attachments: false }
  await api(p('fajar'), `/api/ruangtim/cards/${kas}/recurrence`, 'PUT', { listId: keuangan.lists[Object.keys(keuangan.lists)[0]], rule: { frequency: 'weekly', days: [4], time: '08:00', start: dayKeyOf(0), end: null, suffix: 'date', copy } })
  const laporan = await card(sari, { name: 'Laporan harian lapangan', by: 'mira', members: ['budi'], now: true, note: ['Foto progres, jumlah tukang, material masuk.'] })
  await api(p('mira'), `/api/ruangtim/cards/${laporan}/recurrence`, 'PUT', { listId: sari.lists[Object.keys(sari.lists)[0]], rule: { frequency: 'daily', time: '17:00', start: dayKeyOf(0), end: null, suffix: 'date', copy } })
  console.log(`  pertanyaan rutin (${added.rounds} putaran lampau, ${added.answers} jawaban) dan tugas berulang`)

  // The finished project goes to the archive.
  await api(p('mira'), `/api/ruangtim/rooms/${kafe.id}`, 'PATCH', { archived: true })

  // The first round of the daily check-in: wait for the scheduler, then two answers, a comment, a cheer.
  process.stdout.write(`  menunggu putaran pertama "Apa yang kamu kerjakan hari ini?" (${soon} WIB)…`)
  let round = null
  for (let tries = 0; tries < 40 && !round; tries++) {
    round = (await api(p('mira'), `/api/ruangtim/checkins/${daily}`)).rounds[0] ?? null
    if (!round) await new Promise(resolve => setTimeout(resolve, 5_000))
  }
  if (round) {
    const sinta = (await api(p('sinta'), `/api/ruangtim/checkin-rounds/${round.id}/answers`, 'POST', { body: doc('Revisi gambar kerja kitchen set Bu Sari, lalu render ruang keluarga.') })).id
    await api(p('dewi'), `/api/ruangtim/checkin-rounds/${round.id}/answers`, 'POST', { body: doc('Render 3D lobby PT Sinar Jaya untuk presentasi jam 2.') })
    await api(p('mira'), `/api/ruangtim/checkin-answers/${sinta}/comments`, 'POST', { content: doc('Render ruang keluarga kirim ke saya dulu sebelum ke klien ya.') })
    await api(p('mira'), '/api/ruangtim/cheers', 'POST', { targetType: 'checkin_answer', targetId: sinta, content: '👍' })
    console.log(' 2 jawaban')
  } else console.log(' belum terbuka (alarm Durable Object tidak berjalan?)')

  printReport(expectedReport())
  console.log(`  (dihitung pada ${new Date(NOW).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB; "Terlambat" bertambah saat tenggat lewat)`)

  console.log('\nSelesai. Masuk dengan salah satu akun ini (kata sandi semua: Demo-2026!):')
  for (const [name, short, role] of PEOPLE) console.log(`  ${`${short}@${DOMAIN}`.padEnd(26)} ${role.padEnd(12)} ${name}`)
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1) })
