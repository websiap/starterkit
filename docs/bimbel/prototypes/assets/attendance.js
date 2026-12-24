// The list of `Kehadiran siswa` (SPEC §6.14), shared by the teacher's phone (guru.html) and the admins' page
// (app-kehadiran.html). One tap saves; the rules are in window.S and throw the message to show. A teacher never sees rupiah.
(() => {
const db = S.db, $ = (id) => document.getElementById(id)
const add = (d, n) => S.addDays(d, n), weekday = (d) => new Date(d + 'T00:00:00Z').getUTCDay() || 7
const icon = (name, cls = 'size-4') => `<i data-lucide="${name}" class="${cls}"></i>`
const TONE = { hadir: 'border-success bg-success text-success-foreground', izin: 'border-warning bg-warning text-warning-foreground', alpa: 'border-destructive bg-destructive text-white' }
const LABEL = { hadir: 'Hadir', izin: 'Izin', alpa: 'Alpa' }
let date = S.TODAY, rows = [], noteFor = null, chosen = {}

document.addEventListener('DOMContentLoaded', () => document.body.insertAdjacentHTML('beforeend',
  UI.dialog('hNote', '<span id="hNoteTitle"></span>', '<div id="hNoteBody" class="space-y-4"></div><p id="hNoteErr" class="text-sm text-destructive" hidden></p>', `<button id="hNoteDel" class="btn btn-ghost mr-auto text-destructive" onclick="H.remove()">Hapus</button><button class="btn btn-outline" data-close>Batal</button><button class="btn btn-primary" onclick="H.saveNote()">Simpan</button>`)
  + UI.dialog('hExtra', '<span id="hExtraTitle"></span>', '<div id="hExtraBody" class="space-y-4"></div><p id="hExtraErr" class="text-sm text-destructive" hidden></p>', `<button class="btn btn-outline" data-close>Batal</button><button class="btn btn-primary" onclick="H.saveExtra()">Simpan</button>`)))

/** Sessions left or owed, as a badge; nothing for a program that counts neither. */
function packBadge(enrollmentId) {
  const p = S.pack(enrollmentId)
  if (!p) return S.visits(enrollmentId) ? '<span class="badge badge-outline">Per kedatangan</span>' : ''
  return p.debt ? `<span class="badge badge-destructive">Hutang ${p.debt} sesi</span>` : p.left ? `<span class="badge ${p.left <= 2 ? 'badge-warning' : 'badge-secondary'}">Sisa ${p.left} sesi</span>` : '<span class="badge badge-warning">Sesi habis</span>'
}
const packDue = (enrollmentId) => { const p = S.pack(enrollmentId); return p?.left && p.until ? `berlaku sampai ${UI.date(p.until)}` : '' }
function effect(l) {
  const e = S.effect(l), p = S.pack(l.enrollmentId)
  return e === 'paket' ? `${icon('circle-check', 'size-3.5 text-success')} Memakai 1 sesi`
    : e === 'hutang' ? `${icon('circle-alert', 'size-3.5 text-destructive')} <span class="text-destructive">Hutang sesi, belum tertutup. ${S.asTeacher ? 'Tetap tercatat.' : p.unpaid ? 'Paket berikutnya belum dibayar.' : 'Tawarkan isi ulang.'}</span>`
    : e === 'kunjungan' ? `${icon('circle-check', 'size-3.5 text-success')} Dihitung 1 kunjungan`
    : e === 'ditagih' ? `${icon('lock', 'size-3.5')} Sudah ditagih, tidak bisa diubah` : p || S.visits(l.enrollmentId) ? `${icon('minus', 'size-3.5')} ${p ? 'Tidak memakai sesi' : 'Tidak dihitung'}` : ''
}
function row(r, i) {
  const time = `<div class="shrink-0 text-xs tabular-nums text-muted-foreground md:w-24 md:text-sm md:text-foreground">${S.hm(r.start)}${r.end ? `–${S.hm(r.end)}` : ''}${r.extra ? '<span class="ml-2 text-xs text-muted-foreground md:ml-0 md:block">Tambahan</span>' : ''}</div>`, teacher = S.asTeacher ? '' : UI.esc(S.teacher(r.teacherId)?.name || 'Tanpa guru')
  const shell = (main, side) => `<li class="flex flex-col gap-2.5 p-3 md:flex-row md:items-center md:p-4"><div class="flex min-w-0 flex-1 flex-col gap-0.5 md:flex-row md:items-baseline md:gap-3">${time}<div class="min-w-0 flex-1">${main}</div></div>${side}</li>`
  if (!r.student) return shell(`<div class="font-medium">Sesi kelompok</div><div class="text-xs text-muted-foreground">${teacher ? `${teacher} · ` : ''}Jadwalnya tidak menyebut nama siswa.</div>`, `<button class="btn btn-outline h-11 md:h-9" onclick="H.openExtra(${r.start},${r.teacherId})">${icon('user-plus')}Tambah siswa</button>`)
  const l = r.lesson, e = r.enrollment, locked = l?.lineId
  const name = S.asTeacher ? `<span class="font-medium">${UI.esc(r.student.name)}</span>` : `<a class="font-medium hover:underline" href="app-kartu.html?id=${r.student.id}">${UI.esc(r.student.name)}</a>`
  if (!e) return shell(`${name}<div class="text-xs text-muted-foreground">${S.enrollmentsOf(r.student.id).some((x) => S.openPause(x.id)) ? 'Sedang cuti' : 'Tidak ikut program di tanggal ini'}</div>`, '')
  const program = r.options.length > 1 && !locked ? `<select class="input h-8 w-auto max-w-full py-0 text-xs" aria-label="Program ${UI.esc(r.student.name)}" onchange="H.program(${i},+this.value)">${r.options.map((x) => `<option value="${x.id}" ${x.id === e.id ? 'selected' : ''}>${UI.esc(S.program(x.programId).name)}</option>`).join('')}</select>` : `<span>${UI.esc(S.program(e.programId).name)}</span>`
  const main = `<div class="flex items-center justify-between gap-2 md:justify-start">${name}<span class="shrink-0">${packBadge(e.id)}</span></div>
    <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">${program}<span>${[teacher, packDue(e.id)].filter(Boolean).join(' · ')}</span></div>
    ${l ? `<div class="mt-1 flex items-start gap-1 text-xs text-muted-foreground [&>svg]:mt-0.5 [&>svg]:shrink-0">${effect(l)}</div>` : ''}${l?.note ? `<div class="mt-1 text-xs italic">“${UI.esc(l.note)}”</div>` : ''}
    ${!S.asTeacher && window.B && S.pack(e.id) && !S.pack(e.id).left && e.status === 'aktif' ? `<button class="btn btn-outline btn-sm mt-2" onclick="B.openRefill(${e.id})">${icon('plus')}Isi ulang paket</button>` : ''}`
  const side = `<div class="flex items-center gap-2"><div class="grid flex-1 grid-cols-3 gap-1.5 md:w-60 md:flex-none" role="group" aria-label="Kehadiran ${UI.esc(r.student.name)}">${Object.keys(LABEL).map((k) => `<button class="h-11 rounded-md border text-sm font-medium md:h-9 ${l?.status === k ? TONE[k] : 'bg-background hover:bg-accent'} disabled:opacity-60" aria-pressed="${l?.status === k}" ${locked ? 'disabled' : ''} onclick="H.tap(${i},'${k}')">${LABEL[k]}</button>`).join('')}</div>
    <button class="btn btn-ghost btn-icon h-11 w-11 shrink-0 md:h-9 md:w-9" aria-label="Catatan" title="Catatan" onclick="H.openNote(${i})">${icon(l?.note ? 'message-square-text' : 'message-square-plus')}</button></div>`
  return shell(main, side)
}
const waiting = (d) => S.dayList(d).filter((r) => r.student && r.enrollment && !r.lesson).length

window.H = {
  packBadge, packDue, waiting,
  get date() { return date }, set date(d) { date = d },
  /** The whole list for one day. `S.asTeacher` narrows it. */
  html() {
    rows = S.dayList(date).map((r) => { const id = chosen[`${date}|${r.start}|${r.student?.id}`]; return !r.lesson && id ? { ...r, enrollment: r.options.find((e) => e.id === id) || r.enrollment } : r })
    const can = rows.filter((r) => r.student && r.enrollment), done = can.filter((r) => r.lesson).length, strip = Array.from({ length: S.teacherDays + 1 }, (_, i) => add(S.TODAY, i - S.teacherDays))
    const long = new Date(date + 'T00:00:00').toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' })
    return `<div class="grid grid-cols-8 gap-1" role="group" aria-label="Pilih hari">${strip.map((d) => { const n = waiting(d), on = d === date
        return `<button class="flex min-h-14 flex-col items-center justify-center rounded-lg border py-1 text-xs ${on ? 'border-primary bg-primary text-primary-foreground' : S.dayList(d).length ? 'bg-card' : 'border-transparent text-muted-foreground'}" aria-pressed="${on}" aria-label="${UI.date(d)}${n ? `, ${n} belum dicatat` : ''}" onclick="H.go('${d}')"><span>${S.DAYS[weekday(d)].slice(0, 3)}</span><span class="text-sm font-semibold tabular-nums">${+d.slice(8)}</span><span class="h-1.5 w-1.5 rounded-full ${!n ? 'bg-transparent' : on ? 'bg-primary-foreground' : 'bg-warning'}"></span></button>` }).join('')}</div>
      <div class="flex items-center justify-between gap-2"><div class="min-w-0"><h2 class="font-medium">${date === S.TODAY ? 'Hari ini, ' : ''}${long}</h2><p class="text-sm text-muted-foreground">${can.length ? `${done} dari ${can.length} siswa sudah dicatat` : rows.length ? 'Belum ada siswa yang dicatat.' : S.weekdays.includes(weekday(date)) ? 'Tidak ada sesi di jadwal.' : 'Bukan hari belajar.'}</p></div>
        ${S.asTeacher || S.branch ? `<button class="btn btn-outline btn-sm shrink-0" onclick="H.openExtra()">${icon('plus')}Sesi tambahan</button>` : ''}</div>
      ${rows.length ? `<ul class="divide-y rounded-xl border bg-card">${rows.map(row).join('')}</ul>` : ''}`
  },
  refresh() { (window.render || window.draw)(); P.icons() },
  go(d) { if (!d) return; date = d; H.refresh() },
  /** Answers with a toast only when there is something the row does not say. */
  tap(i, status) {
    const r = rows[i], had = r.lesson && S.effect(r.lesson)
    if (r.lesson?.status === status) return
    try {
      const l = S.mark({ enrollmentId: r.enrollment.id, date, start: r.start, teacherId: r.teacherId, status })
      if (S.effect(l) === 'hutang' && had !== 'hutang') P.toast(S.asTeacher ? `Tersimpan. Sesi ${r.student.name} habis, dicatat sebagai hutang sesi.` : `Tersimpan. Paket sesi ${r.student.name} habis. Tawarkan isi ulang.`)
      if (r.lesson && r.lesson.status !== status && !S.asTeacher) S.log('Kehadiran diubah', `${r.student.name}, ${date}: ${status}`, r.branchId)
    } catch (e) { P.toast(e.message, 'error') }
    H.refresh()
  },
  /** Another program for the same hour: the record moves with it. */
  program(i, enrollmentId) {
    const r = rows[i]; chosen[`${date}|${r.start}|${r.student.id}`] = enrollmentId
    try { if (r.lesson) { const { status, note, teacherId } = r.lesson; S.unmark(r.lesson.id); S.mark({ enrollmentId, date, start: r.start, teacherId, status, note }) } } catch (e) { P.toast(e.message, 'error') }
    H.refresh()
  },
  openNote(i) {
    const r = noteFor = rows[i], l = r.lesson
    $('hNoteTitle').textContent = r.student.name; $('hNoteErr').hidden = true; $('hNoteDel').hidden = !l
    $('hNoteBody').innerHTML = `<p class="text-sm text-muted-foreground">${UI.date(date)}, ${S.hm(r.start)} · ${UI.esc(S.program(r.enrollment.programId).name)}${l ? ` · ${LABEL[l.status]}` : ''}</p>${l ? UI.field('Catatan', `<textarea id="hNoteText" class="textarea" maxlength="200" placeholder="Materi, alasan izin, atau hal lain">${UI.esc(l.note)}</textarea>`) : '<p class="text-sm">Pilih Hadir, Izin, atau Alpa dulu, lalu tulis catatannya.</p>'}`
    document.querySelector('#hNote [data-foot] .btn-primary').hidden = !l; P.open('hNote')
  },
  saveNote() { const l = noteFor.lesson; try { S.mark({ ...l, note: $('hNoteText').value.trim() }); P.close('hNote'); H.refresh() } catch (e) { $('hNoteErr').textContent = e.message; $('hNoteErr').hidden = false } },
  remove() {
    const debt = S.effect(noteFor.lesson)
    try { S.unmark(noteFor.lesson.id); if (!S.asTeacher) S.log('Kehadiran dihapus', `${noteFor.student.name}, ${date}`, noteFor.branchId); P.close('hNote'); H.refresh(); P.toast(debt === 'paket' ? 'Kehadiran dihapus. Sesinya kembali.' : 'Kehadiran dihapus.') } catch (e) { $('hNoteErr').textContent = e.message; $('hNoteErr').hidden = false }
  },
  /** An extra lesson, or a student of a group session (then the hour is given). */
  openExtra(start, teacherId) {
    const list = db.students.filter((s) => !s.archived && s.status === 'aktif' && (S.asTeacher ? S.ownStudent(s) : S.inScope(s.branchId))).sort((a, b) => a.name.localeCompare(b.name))
    H.extra = { teacherId }; $('hExtraTitle').textContent = start == null ? 'Sesi tambahan' : 'Tambah siswa ke sesi kelompok'; $('hExtraErr').hidden = true
    $('hExtraBody').innerHTML = `${UI.field('Siswa', `<select id="hxStudent" class="input" onchange="H.drawExtra()">${list.map((s) => `<option value="${s.id}">${UI.esc(s.name)}, ${S.gradeLabel(s.grade)}</option>`).join('')}</select>`)}<div id="hxProgram"></div>
      <div class="grid grid-cols-2 gap-3">${UI.field('Tanggal', `<input id="hxDate" type="date" class="input" value="${date}" max="${S.TODAY}" ${S.asTeacher ? `min="${add(S.TODAY, -S.teacherDays)}"` : ''} onchange="H.drawExtra()">`)}${UI.field('Jam mulai', `<input id="hxStart" type="time" class="input" value="${start == null ? '10:00' : S.hm(start).replace('.', ':')}">`)}</div>
      ${UI.field('Kehadiran', `<select id="hxStatus" class="input">${Object.entries(LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>`)}${UI.field('Catatan', '<input id="hxNote" class="input" maxlength="200">')}`
    H.drawExtra(); P.open('hExtra')
  },
  drawExtra() {
    const options = S.attends(+$('hxStudent').value, $('hxDate').value || S.TODAY, 0)
    $('hxProgram').innerHTML = options.length ? UI.field('Program', `<select id="hxEnroll" class="input">${options.map((e) => { const p = S.pack(e.id); return `<option value="${e.id}">${UI.esc(S.program(e.programId).name)}${p ? p.debt ? ` (hutang ${p.debt} sesi)` : ` (sisa ${p.left} sesi)` : ''}</option>` }).join('')}</select>`) : '<p class="text-sm text-warning">Siswa tidak ikut program di tanggal ini.</p>'
  },
  saveExtra() {
    try {
      if (!$('hxEnroll')) throw new Error('Siswa tidak ikut program di tanggal ini.')
      if (!$('hxStart').value) throw new Error('Jam mulai wajib diisi.')
      const s = S.student(+$('hxStudent').value), l = S.mark({ enrollmentId: +$('hxEnroll').value, date: $('hxDate').value, start: S.parseHm($('hxStart').value), status: $('hxStatus').value, note: $('hxNote').value.trim(), teacherId: H.extra.teacherId || S.asTeacher || s.teacherId, fresh: true })
      date = l.date; P.close('hExtra'); H.refresh(); P.toast(S.effect(l) === 'hutang' ? `Tersimpan. Sesi ${s.name} habis, dicatat sebagai hutang sesi.` : 'Kehadiran tersimpan.')
    } catch (e) { $('hExtraErr').textContent = e.message; $('hExtraErr').hidden = false }
  },
}
})()
