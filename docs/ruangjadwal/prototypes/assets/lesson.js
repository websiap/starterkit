// One lesson in a side sheet: what the matrix of "Pembagian tugas" cannot show (classes together, several teachers, rooms, fixed times).
let entry = null
const lessonSheet = () => UI.sheet('lesson', '<span id="l-title"></span>', '<form id="l-form" class="space-y-5" onsubmit="event.preventDefault();storeLesson()"></form>', '<button id="l-delete" class="btn btn-ghost mr-auto text-destructive" onclick="removeLesson()">Hapus</button><button class="btn btn-outline" data-close>Batal</button><button class="btn btn-primary" type="submit" form="l-form">Simpan</button>')

function editLesson(id) {
  const l = id && S.find(S.db.lessons, id)
  entry = l ? { id, subject: l.subject, teachers: [...l.teachers], classes: [...l.classes], blocks: l.blocks.join('+'), rooms: [...l.rooms], allRooms: Boolean(l.allRooms), fixed: (l.fixed ?? []).map((x) => x ? { ...x } : null), across: Boolean(l.across), note: l.note || '', mode: 'together' }
    : { id: null, subject: 0, teachers: [], classes: [], blocks: '2', rooms: [], allRooms: false, fixed: [], across: false, note: '', mode: 'each' }
  $('l-title').textContent = l ? 'Ubah pelajaran' : 'Tambah pelajaran'; $('l-delete').hidden = !l
  drawLesson(); P.open('lesson')
}
const chips = (list, key, label) => `<div class="flex flex-wrap gap-1.5" role="group" aria-label="${label}">${list.map((x) => `<button type="button" class="rounded-md border px-2.5 py-1.5 text-sm hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground" aria-pressed="${entry[key].includes(x.id)}" onclick="toggleEntry('${key}',${x.id})">${esc(x.name)}</button>`).join('')}</div>`
function toggleEntry(key, id) { entry[key] = entry[key].includes(id) ? entry[key].filter((x) => x !== id) : [...entry[key], id]; if (key === 'rooms' && entry.rooms.length < 2) entry.allRooms = false; drawLesson() }
function setEntry(key, value) { entry[key] = value; drawLesson() }
function setEntryHours(delta) {
  let hours = 2
  try { hours = S.parseSplit(entry.blocks).reduce((a, b) => a + b, 0) } catch { hours = entry.blocks.split('+').reduce((a, b) => a + (Number(b) || 0), 0) || 2 }
  const next = Math.max(1, Math.min(60, hours + delta))
  const opts = S.splitOptions(next)
  if (opts.length) { entry.blocks = opts[0].text; entry.fixed = entry.fixed.slice(0, opts[0].text.split('+').length) }
  drawLesson()
}
function setEntrySplit(text) {
  try {
    const parts = S.parseSplit(text)
    entry.blocks = parts.join('+')
    entry.fixed = entry.fixed.slice(0, parts.length)
  } catch (e) { P.toast(e.message, 'error') }
  drawLesson()
}
function setEntryFixed(i, day, period) {
  while (entry.fixed.length <= i) entry.fixed.push(null)
  entry.fixed[i] = day && period ? { day, period } : null
  drawLesson()
}
function addEntryTeacher() {
  const next = S.TEACHERS.find((t) => t.subjects.includes(entry.subject) && !entry.teachers.includes(t.id)) ?? S.TEACHERS.find((t) => !entry.teachers.includes(t.id))
  if (!next) { P.toast('Semua guru sudah dipilih.', 'error'); return }
  entry.teachers.push(next.id); drawLesson()
}
function drawLesson() {
  const scroll = $('l-form').parentElement.scrollTop
  let parts = []
  try { parts = S.parseSplit(entry.blocks) } catch { parts = entry.blocks.split('+').map(Number).filter((x) => x > 0) }
  const hours = parts.reduce((a, b) => a + b, 0), n = entry.classes.length, opts = S.splitOptions(hours)
  const twin = !entry.id && entry.subject && entry.classes.filter((c) => S.db.lessons.some((l) => l.subject === entry.subject && l.classes.includes(c)))
  const bell = entry.classes.length ? S.bellOf(entry.classes[0]) : S.BELLS[0]
  const activeDays = [1, 2, 3, 4, 5, 6, 7].filter((d) => bell && S.periods(bell, d).length)
  const maxPeriod = Math.max(0, ...activeDays.map((d) => S.periods(bell, d).length))
  $('l-form').innerHTML = `
    ${UI.field('Mapel', `<select class="input" aria-label="Mapel" onchange="setEntry('subject',Number(this.value))"><option value="0">Pilih mapel</option>${S.SUBJECTS.map((s) => `<option value="${s.id}" ${s.id === entry.subject ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`)}
    ${UI.field('Kelas', chips(S.CLASSES, 'classes', 'Kelas'))}
    ${n > 1 && !entry.id ? `<fieldset class="space-y-2 rounded-lg border p-3"><legend class="px-1 text-sm font-medium">Kelas belajar</legend>
      ${[['each', 'Sendiri-sendiri', `${n} pelajaran, satu per kelas`], ['together', 'Digabung pada jam yang sama', `1 pelajaran untuk ${n} kelas sekaligus`]].map(([k, l, d]) => `<label class="flex items-start gap-2 text-sm"><input type="radio" name="mode" class="mt-1 accent-primary" ${entry.mode === k ? 'checked' : ''} onchange="setEntry('mode','${k}')"><span><span class="block font-medium">${l}</span><span class="text-muted-foreground">${d}</span></span></label>`).join('')}</fieldset>` : n > 1 ? `<p class="text-sm text-muted-foreground">1 pelajaran untuk ${n} kelas sekaligus.</p>` : ''}
    ${twin?.length ? `<p class="text-sm text-warning">${esc(S.names(twin.map(S.klass)))} sudah punya pelajaran ${esc(S.subject(entry.subject).name)}.</p>` : ''}
    ${UI.field('Guru', `<div class="space-y-2">${entry.teachers.map((t, i) => `<div class="flex gap-2"><select class="input" aria-label="Guru ${i + 1}" onchange="entry.teachers[${i}]=Number(this.value);drawLesson()">${S.TEACHERS.map((x) => `<option value="${x.id}" ${x.id === t ? 'selected' : ''}>${esc(x.name)} (${S.teacherHours(x.id)}/${S.teacherFree(x.id)} jam)</option>`).join('')}</select><button type="button" class="btn btn-ghost btn-icon" aria-label="Hapus guru ${i + 1}" onclick="entry.teachers.splice(${i},1);drawLesson()"><i data-lucide="x"></i></button></div>`).join('')}
      ${S.TEACHERS.length ? `<button type="button" class="btn btn-outline btn-sm" onclick="addEntryTeacher()"><i data-lucide="plus"></i>${entry.teachers.length ? 'Guru lain yang ikut mengajar' : 'Pilih guru'}</button>` : '<p class="text-xs text-muted-foreground">Boleh dikosongkan bila belum ada guru.</p>'}</div>`, 'Boleh dikosongkan bila tanpa guru atau belum dibagi.')}
    <div class="space-y-2"><span class="label">Jam seminggu</span>
      <div class="flex items-center gap-2"><button type="button" class="btn btn-outline btn-icon" aria-label="Kurangi jam" ${hours <= 1 ? 'disabled' : ''} onclick="setEntryHours(-1)"><i data-lucide="minus"></i></button><span class="w-16 text-center text-sm font-medium tabular-nums">${hours} jam</span><button type="button" class="btn btn-outline btn-icon" aria-label="Tambah jam" ${hours >= 60 ? 'disabled' : ''} onclick="setEntryHours(1)"><i data-lucide="plus"></i></button></div>
      <div class="flex flex-wrap items-center gap-1.5">${opts.map((x) => `<button type="button" class="rounded-md border px-2.5 py-1.5 text-sm tabular-nums hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground" title="${esc(x.words)}" aria-pressed="${entry.blocks === x.text}" onclick="setEntrySplit(${js(x.text)})">${esc(x.text)}</button>`).join('')}<input class="input w-28" aria-label="Tulis pembagian sendiri" value="${esc(entry.blocks)}" onchange="setEntrySplit(this.value)"></div>
      <p class="text-xs text-muted-foreground">${parts.length} pertemuan${parts.length > 1 ? ', masing-masing di hari yang berbeda' : ''}.</p></div>
    ${S.ROOMS.length ? UI.field('Ruang', chips(S.ROOMS, 'rooms', 'Ruang'), entry.rooms.length > 1 && !entry.allRooms ? 'Aplikasi memilih salah satu untuk setiap pertemuan.' : entry.rooms.length ? '' : 'Kosongkan bila belajar di kelasnya sendiri.') : ''}
    ${entry.rooms.length > 1 ? `<label class="flex items-start gap-2 text-sm"><input type="checkbox" class="mt-0.5 accent-primary" ${entry.allRooms ? 'checked' : ''} onchange="entry.allRooms=this.checked;drawLesson()"><span><span class="block font-medium">Memakai semua ruang</span><span class="text-xs text-muted-foreground">Untuk mapel pilihan yang memecah kelas ke beberapa ruang pada jam yang sama.</span></span></label>` : ''}
    ${parts.length && activeDays.length ? `<div class="space-y-2"><span class="label">Waktu tetap <span class="font-normal text-muted-foreground">(opsional)</span></span>${parts.map((len, i) => { const fix = entry.fixed[i] ?? null, day = fix?.day ?? 0, period = fix?.period ?? 0
      return `<div class="flex flex-wrap items-center gap-2 text-sm"><span class="w-24 text-muted-foreground">Pert. ${i + 1} (${len} jam)</span><select class="input h-8 w-28" aria-label="Hari pertemuan ${i + 1}" onchange="setEntryFixed(${i},Number(this.value),${period || 1})"><option value="0">Bebas</option>${activeDays.map((d) => `<option value="${d}" ${d === day ? 'selected' : ''}>${S.DAYS[d]}</option>`).join('')}</select>${day ? `<select class="input h-8 w-24" aria-label="Jam pertemuan ${i + 1}" onchange="setEntryFixed(${i},${day},Number(this.value))">${Array.from({ length: maxPeriod }, (_, k) => k + 1).map((p) => `<option value="${p}" ${p === period ? 'selected' : ''}>Jam ${p}</option>`).join('')}</select>` : ''}</div>` }).join('')}</div>` : ''}
    <label class="flex items-start gap-2 text-sm"><input type="checkbox" class="mt-0.5 accent-primary" ${entry.across ? 'checked' : ''} onchange="entry.across=this.checked">Satu pertemuan boleh terpotong istirahat</label>
    ${UI.field('Catatan', `<input class="input" maxlength="200" aria-label="Catatan" value="${esc(entry.note)}" onchange="entry.note=this.value">`)}`
  $('l-form').parentElement.scrollTop = scroll; P.icons()
}
function storeLesson() {
  try {
    const { id, mode, ...input } = entry
    const parts = S.parseSplit(input.blocks)
    const fixed = input.fixed.slice(0, parts.length).map((x) => x && x.day && x.period ? { day: x.day, period: x.period } : null)
    S.saveLesson(id, { ...input, teachers: [...new Set(input.teachers)], classes: [...input.classes].sort((a, b) => a - b), fixed, allRooms: entry.rooms.length > 1 && entry.allRooms }, mode)
    P.close('lesson'); render(); P.toast('Pelajaran disimpan.')
  } catch (e) { P.toast(e.message, 'error') }
}
function removeLesson() { S.deleteLesson(entry.id); P.close('lesson'); render(); P.toast('Pelajaran dihapus.') }
