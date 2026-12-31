// Making a timetable (SPEC 9), the last step of the guided page. It really places the lessons, with the small solver
// of data.js.
const LIMITS = [[15, 'Cepat', '15 detik'], [60, 'Normal', '1 menit'], [300, 'Teliti', '5 menit']], RULES = [['classes', 'Kelas tidak punya jam kosong di tengah hari', 2], ['teachers', 'Jam kosong guru di antara pelajaran sedikit', 1], ['spread', 'Pertemuan satu mapel tersebar dalam seminggu', 1]]
let from = 'new', skipped = [], limit = 60, weights = Object.fromEntries(RULES.map(([k, , n]) => [k, n])), run = null, result = null
// Classes are added on the same page, so the ones left out are kept, not the ones chosen.
const picked = () => S.CLASSES.map((c) => c.id).filter((id) => !skipped.includes(id)), all = () => picked().length === S.CLASSES.length

const making = () => (run ? working : result ? finished : prepare)()
const segments = (name, options, value, action) => `<div class="tabs-list w-full sm:w-fit" role="radiogroup" aria-label="${name}">${options.map(([k, l]) => `<button class="tabs-trigger" role="radio" aria-checked="${k === value}" aria-selected="${k === value}" onclick="${action(k)}">${l}</button>`).join('')}</div>`

function prepare() {
  const { errors, warnings } = S.checkData(), chosen = picked(), n = S.blocks().filter((b) => b.lesson.classes.every((c) => chosen.includes(c))).length
  const row = (x, bad) => `<li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"><i data-lucide="${bad ? 'circle-x' : 'triangle-alert'}" class="size-4 shrink-0 ${bad ? 'text-destructive' : 'text-warning'}"></i><span class="min-w-0 flex-1 basis-60 text-sm">${esc(x.text)}</span><button class="btn btn-outline btn-sm" onclick="go('${x.step}')">${x.action}</button></li>`
  return `${title('Buat jadwal', 'Aplikasi mencari tempat untuk setiap pelajaran tanpa bentrok. Hasilnya menjadi draf baru.')}
    <div class="space-y-8">
      <section class="space-y-2"><h2 class="font-semibold">Cek data</h2>
        ${errors.length || warnings.length ? `<ul class="divide-y rounded-xl border bg-card px-4">${errors.map((x) => row(x, true)).join('')}${warnings.map((x) => row(x, false)).join('')}</ul>${errors.length ? '<p class="text-sm text-muted-foreground">Jadwal tetap bisa dibuat, tetapi sebagian pelajaran tidak akan mendapat tempat.</p>' : ''}` : '<p class="flex items-center gap-2 text-sm"><i data-lucide="circle-check" class="size-4 text-success"></i>Tidak ada masalah pada data.</p>'}</section>
      <section class="space-y-3"><h2 class="font-semibold">Kelas</h2>
        <div class="flex flex-wrap gap-1.5" role="group" aria-label="Kelas"><button class="btn btn-sm ${all() ? 'btn-primary' : 'btn-outline'}" aria-pressed="${all()}" onclick="skipped=all()?S.CLASSES.map((c)=>c.id):[];render()">Semua</button>${S.CLASSES.map((c) => `<button class="btn btn-sm ${chosen.includes(c.id) ? 'btn-secondary' : 'btn-outline text-muted-foreground'}" aria-pressed="${chosen.includes(c.id)}" onclick="flip(${c.id})">${chosen.includes(c.id) ? '<i data-lucide="check"></i>' : ''}${esc(c.name)}</button>`).join('')}</div></section>
      <section class="space-y-3"><h2 class="font-semibold">Mulai dari</h2>
        ${segments('Mulai dari', [['new', 'Jadwal kosong'], ...(S.db.drafts.length ? [['draft', esc(S.draft().name)]] : [])], from, (k) => `from='${k}';render()`)}
        <p class="text-sm text-muted-foreground">${from === 'new' ? (all() ? 'Semua pelajaran disusun dari awal.' : 'Hanya kelas yang dipilih yang mendapat jadwal.') : `Pelajaran yang dikunci${all() ? '' : ' dan pelajaran kelas lain'} tetap di tempatnya.`}</p></section>
      <section class="space-y-3"><h2 class="font-semibold">Yang diutamakan</h2>
        <div class="divide-y rounded-xl border bg-card px-4">${RULES.map(([k, l]) => `<div class="flex flex-wrap items-center justify-between gap-2 py-3"><span class="text-sm">${l}</span>${segments(l, [[0, 'Abaikan'], [1, 'Penting'], [2, 'Sangat penting']], weights[k], (v) => `weights.${k}=${v};render()`)}</div>`).join('')}</div></section>
      <section class="space-y-3"><h2 class="font-semibold">Waktu mencari</h2>${segments('Waktu mencari', LIMITS.map(([s, l, d]) => [s, `${l} <span class="hidden font-normal opacity-70 sm:inline">${d}</span>`]), limit, (k) => `limit=${k};render()`)}<p class="text-sm text-muted-foreground">Berhenti lebih cepat bila sudah tidak bisa lebih baik.</p></section>
      <button class="btn btn-primary btn-lg w-full sm:w-auto" ${n ? '' : 'disabled'} onclick="start()"><i data-lucide="wand-sparkles"></i>${errors.length ? 'Tetap buat jadwal' : 'Buat jadwal'}</button>
    </div>`
}
function flip(id) { skipped = skipped.includes(id) ? skipped.filter((x) => x !== id) : [...skipped, id]; render() }

function start() {
  const base = from === 'draft' ? structuredClone(S.draft().places) : {}
  run = { chosen: picked(), solver: S.solver(base, picked()), began: performance.now(), base: from === 'draft' ? S.draft().name : '' }; result = null
  render(); tick()
}
function tick() {
  if (!run) return
  const until = performance.now() + 40; while (performance.now() < until && !run.solver.done) run.solver.step()
  const passed = (performance.now() - run.began) / 1000
  if (run.solver.done || passed >= limit) return finish()
  const { placed, total, places } = run.solver
  if ($('w-count') && (!run.shown || passed - run.shown > 0.3)) { run.shown = passed; const q = S.quality(places); $('w-count').textContent = `${placed} dari ${total}`; $('w-bar').style.width = placed / total * 100 + '%'; $('w-time').textContent = `${Math.floor(passed)} detik`; $('w-class').textContent = q.classes; $('w-teacher').textContent = q.teachers; $('w-now').textContent = placed < total ? 'Mencari tempat…' : 'Semua sudah mendapat tempat. Merapikan jam kosong…' }
  setTimeout(tick)
}
function working() {
  return `${title('Membuat jadwal', 'Biarkan halaman ini terbuka sampai selesai.')}
    <div class="space-y-5 rounded-xl border bg-card p-5">
      <div class="space-y-2"><p id="w-now" class="text-sm" role="status">Mencari tempat…</p><div class="h-2 overflow-hidden rounded-full bg-muted"><div id="w-bar" class="h-full bg-primary transition-[width]" style="width:0"></div></div></div>
      <dl class="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">${[['Mendapat tempat', 'w-count'], ['Waktu', 'w-time'], ['Jam kosong kelas', 'w-class'], ['Jam kosong guru', 'w-teacher']].map(([l, id]) => `<div><dt class="text-muted-foreground">${l}</dt><dd id="${id}" class="text-lg font-semibold tabular-nums">–</dd></div>`).join('')}</dl>
      <button class="btn btn-outline" onclick="finish()"><i data-lucide="square"></i>Berhenti dan pakai hasil terbaik</button>
    </div>`
}
function finish() {
  const { chosen } = run, { places } = run.solver, list = S.placed(places)
  const name = `Draf ${S.db.next.draft}`
  const saved = structuredClone(places)
  S.addDraft(name, saved)
  const st = S.status(saved)
  result = {
    name,
    seconds: Math.round((performance.now() - run.began) / 1000),
    total: S.blocks().filter((b) => b.lesson.classes.some((c) => chosen.includes(c))).length,
    left: S.blocks().filter((b) => b.lesson.classes.some((c) => chosen.includes(c)) && !list.some((x) => x.key === b.key)).map((b) => S.why(places, b)),
    status: st,
    ...S.quality(saved),
  }
  run = null; render(); if (step !== 'buat') P.toast(`${name} sudah jadi.`)
}
function finished() {
  const r = result, st = r.status, fine = st.complete
  return `${title(fine ? 'Jadwal lengkap' : st.text, `Disimpan sebagai ${esc(r.name)}, selesai dalam ${r.seconds} detik.`)}
    <div class="space-y-6">
      <dl class="grid grid-cols-2 gap-y-4 rounded-xl border bg-card py-4 text-center text-sm sm:grid-cols-5 sm:divide-x">${[
        ['Mendapat tempat', `${st.placed} dari ${st.total}`],
        ['Tanpa guru', st.noTeacher],
        ['Bentrok', st.conflicts],
        ['Jam kosong kelas', r.classes],
        ['Jam kosong guru', r.teachers],
      ].map(([l, v]) => `<div class="px-2"><dt class="text-muted-foreground">${l}</dt><dd class="text-lg font-semibold tabular-nums">${v}</dd></div>`).join('')}</dl>
      ${r.left.length ? `<section class="space-y-2"><h2 class="font-semibold">Kenapa tidak mendapat tempat</h2><ul class="divide-y rounded-xl border bg-card px-4 text-sm">${r.left.map((x) => `<li class="py-3">${esc(x)}</li>`).join('')}</ul></section>` : ''}
      <div class="flex flex-wrap gap-2"><a class="btn btn-primary" href="app-papan.html"><i data-lucide="layout-grid"></i>Buka di papan</a>${st.noTeacher ? `<button class="btn btn-outline" onclick="go('tugas')"><i data-lucide="users"></i>Bagi tugas</button>` : ''}<button class="btn btn-outline" onclick="start()"><i data-lucide="refresh-cw"></i>Coba lagi</button><button class="btn btn-ghost" onclick="result=null;render()">Kembali ke pilihan</button></div>
    </div>`
}
addEventListener('beforeunload', (e) => { if (run) e.preventDefault() })
