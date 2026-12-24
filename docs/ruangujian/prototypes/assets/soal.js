// Draws one question the way a participant sees it: used by the exam page and by the editor's preview.
// Load after data.js. Formulas need KaTeX (loaded by the page); without it the source shows.
(() => {
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const TYPES = {
  single: ['Pilihan ganda', 'circle-dot'], multiple: ['Pilihan ganda kompleks', 'square-check-big'], truefalse: ['Benar/salah', 'check-check'],
  match: ['Menjodohkan', 'arrow-left-right'], order: ['Mengurutkan', 'list-ordered'], category: ['Mengelompokkan', 'boxes'],
  short: ['Isian singkat', 'text-cursor-input'], blank: ['Isi bagian kosong', 'square-pen'], essay: ['Uraian', 'text'],
}

/** Markdown without HTML (a small part of it), `$…$` formulas, and `![](file:id)` images. */
function text(source) {
  return String(source ?? '').split(/(\$[^$\n]+\$)/).map((part, i) => {
    if (i % 2) { try { return window.katex ? window.katex.renderToString(part.slice(1, -1), { throwOnError: false }) : `<code>${esc(part)}</code>` } catch { return esc(part) } }
    return esc(part)
      .replace(/!\[\]\(file:([\w-]+)\)\n?/g, (_, id) => S.db.files[id] ? `<img src="${esc(S.db.files[id])}" alt="Gambar soal" class="my-3 block max-h-64 w-auto max-w-full rounded-lg border bg-white">` : '<span class="badge badge-destructive">Gambar tidak ditemukan</span>')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/\n/g, '<br>')
  }).join('')
}

/** The same mixed order every time, so nothing moves when the page is drawn again. */
const mixed = (list, key) => list.map((x, i) => [x, [...(key(x) + i)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7)]).sort((a, b) => a[1] - b[1]).map(([x]) => x)

function answered(q, a) {
  if (a === undefined || a === null) return false
  if (q.type === 'single') return a >= 0
  if (typeof a === 'string') return !!a.trim()
  return Array.isArray(a) ? a.length > 0 : Object.values(a).some((v) => v !== '' && v !== null && v !== undefined)
}

const choice = (on) => `flex w-full items-start gap-3 rounded-lg border p-3 text-left ${on ? 'border-primary bg-primary/8 ring-1 ring-primary' : 'bg-card hover:bg-accent/50'}`
const mark = (on, square) => `<span class="mt-0.5 flex size-5 shrink-0 items-center justify-center border ${square ? 'rounded' : 'rounded-full'} ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background'}">${on ? (square ? '<i data-lucide="check" class="size-3.5"></i>' : '<span class="size-2 rounded-full bg-current"></span>') : ''}</span>`

function area(q, a) {
  const c = q.content
  if (q.type === 'single') return `<div role="radiogroup" aria-label="Pilihan jawaban" class="space-y-2">${c.options.map((o, i) => `<button role="radio" aria-checked="${a === i}" data-pick="${i}" class="${choice(a === i)}">${mark(a === i)}<span class="min-w-0"><b class="mr-1.5">${'ABCDEFGH'[i]}.</b>${text(o.t)}</span></button>`).join('')}</div>`
  if (q.type === 'multiple') return `<div role="group" aria-label="Pilihan jawaban" class="space-y-2"><p class="text-sm text-muted-foreground">Boleh lebih dari satu jawaban.</p>${c.options.map((o, i) => { const on = (a ?? []).includes(i); return `<button role="checkbox" aria-checked="${on}" data-toggle="${i}" class="${choice(on)}">${mark(on, true)}<span class="min-w-0">${text(o.t)}</span></button>` }).join('')}</div>`
  if (q.type === 'truefalse') return `<div class="divide-y rounded-lg border bg-card">${c.rows.map((r, i) => `<div class="flex flex-wrap items-center justify-between gap-2 p-3"><span class="min-w-40 flex-1">${text(r.t)}</span><span class="flex gap-1" role="radiogroup" aria-label="Jawaban">${[[true, 'Benar'], [false, 'Salah']].map(([v, l]) => `<button role="radio" aria-checked="${a?.[i] === v}" data-row="${i}" data-value="${v}" class="btn h-10 ${a?.[i] === v ? 'btn-primary' : 'btn-outline'}">${l}</button>`).join('')}</span></div>`).join('')}</div>`
  if (q.type === 'match') { const rights = mixed([...c.pairs.map((p) => p.r), ...(c.extra ?? [])], String); return `<div class="space-y-2">${c.pairs.map((p, i) => `<label class="grid items-center gap-2 rounded-lg border bg-card p-3 sm:grid-cols-2"><span>${text(p.l)}</span><select data-match="${i}" class="input h-11 bg-background"><option value="">Pilih pasangan…</option>${rights.map((r) => `<option ${a?.[i] === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></label>`).join('')}</div>` }
  if (q.type === 'order') { const now = a ?? mixed(c.items.map((_, i) => i), (i) => c.items[i]); return `<ol class="space-y-2">${now.map((id, at) => `<li draggable="true" data-drag="${at}" class="flex items-center gap-3 rounded-lg border bg-card p-2 pl-3"><b class="w-5 text-muted-foreground">${at + 1}</b><span class="min-w-0 flex-1">${text(c.items[id])}</span><button class="btn btn-outline btn-icon size-10" data-move="${at}" data-by="-1" aria-label="Naikkan" ${at ? '' : 'disabled'}><i data-lucide="arrow-up"></i></button><button class="btn btn-outline btn-icon size-10" data-move="${at}" data-by="1" aria-label="Turunkan" ${at < now.length - 1 ? '' : 'disabled'}><i data-lucide="arrow-down"></i></button></li>`).join('')}</ol>${a ? '' : '<p class="pt-1 text-sm text-muted-foreground">Belum dijawab. Pindahkan paling sedikit satu item.</p>'}` }
  if (q.type === 'category') return `<div class="divide-y rounded-lg border bg-card">${c.items.map((x, i) => `<div class="space-y-2 p-3"><div>${text(x.t)}</div><div class="flex flex-wrap gap-1" role="radiogroup" aria-label="Kelompok">${c.groups.map((g, n) => `<button role="radio" aria-checked="${a?.[i] === n}" data-item="${i}" data-group="${n}" class="btn h-10 ${a?.[i] === n ? 'btn-primary' : 'btn-outline'}">${esc(g)}</button>`).join('')}</div></div>`).join('')}</div>`
  if (q.type === 'short') return `<input data-type class="input h-11 bg-card" placeholder="Tulis jawaban singkat" aria-label="Jawaban" value="${esc(a ?? '')}" autocomplete="off" autocapitalize="off" spellcheck="false">`
  if (q.type === 'essay') return `<textarea data-type class="textarea min-h-40 bg-card" placeholder="Tulis jawabanmu" aria-label="Jawaban" spellcheck="false">${esc(a ?? '')}</textarea>`
  return ''
}

/** Draws `q` with answer `a` in `el`; `change(answer)` runs on each change. */
function mount(el, q, a, change) {
  const set = (value, redraw = true) => { a = value; change(value); if (redraw) draw() }
  const draw = () => {
    let body = text(q.body)
    if (q.type === 'blank') body = body.replace(/\[\[(\d+)\]\]/g, (_, n) => `<input data-blank="${n}" class="input mx-1 my-1 inline-block h-10 w-36 max-w-full bg-card align-middle" aria-label="Bagian kosong ${n}" value="${esc(a?.[n] ?? '')}" autocomplete="off" autocapitalize="off" spellcheck="false">`)
    el.innerHTML = `<div class="leading-relaxed">${body}</div><div class="pt-4">${area(q, a)}</div>`
    P.icons()
  }
  const order = () => a ?? mixed(q.content.items.map((_, i) => i), (i) => q.content.items[i])
  const move = (from, to) => { const list = [...order()]; list.splice(to, 0, ...list.splice(from, 1)); set(list) }
  let dragged = null
  el.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return
    const d = b.dataset
    if (d.pick) set(Number(d.pick))
    else if (d.toggle) { const i = Number(d.toggle), now = a ?? []; set(now.includes(i) ? now.filter((x) => x !== i) : [...now, i].sort((x, y) => x - y)) }
    else if (d.row) set({ ...a, [d.row]: d.value === 'true' })
    else if (d.item) set({ ...a, [d.item]: Number(d.group) })
    else if (d.move) move(Number(d.move), Number(d.move) + Number(d.by))
  }
  el.oninput = (e) => {
    const d = e.target.dataset
    if ('type' in d) set(e.target.value, false)
    else if (d.blank) set({ ...a, [d.blank]: e.target.value }, false)
    else if (d.match) set({ ...a, [d.match]: e.target.value }, false)
  }
  el.ondragstart = (e) => { dragged = Number(e.target.closest('[data-drag]')?.dataset.drag) }
  el.ondragover = (e) => { if (dragged !== null) e.preventDefault() }
  el.ondrop = (e) => { const to = e.target.closest('[data-drag]'); if (to && dragged !== null) { e.preventDefault(); move(dragged, Number(to.dataset.drag)) } dragged = null }
  draw()
}

/** A question on one line, for lists: pictures and blanks as signs. */
const brief = (body) => text(body.replace(/!\[\]\(file:[\w-]+\)/g, '🖼').replace(/\[\[\d+\]\]/g, '____').replace(/\s+/g, ' '))
const tags = (list) => list.map((t) => `<span class="badge badge-secondary font-normal">${esc(t)}</span>`).join('')
/** An on/off switch; `run` is the inline handler. */
const toggle = (on, label, run) => `<button type="button" role="switch" aria-checked="${on}" aria-label="${esc(label)}" onclick="${run}" class="inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 ${on ? 'bg-primary' : 'bg-input'}"><span class="size-4 rounded-full bg-background shadow transition-transform ${on ? 'translate-x-4' : ''}"></span></button>`
/** A menu behind three dots; items are [icon, label, handler, red]. */
const menu = (label, items) => `<details class="relative shrink-0" name="menu"><summary class="btn btn-ghost btn-icon cursor-pointer list-none [&::-webkit-details-marker]:hidden" aria-label="${esc(label)}"><i data-lucide="ellipsis-vertical"></i></summary><div class="absolute right-0 z-10 mt-1 grid w-56 rounded-lg border bg-popover p-1 shadow-lg" onclick="this.parentElement.open=false">${items.filter(Boolean).map(([icon, text, run, red]) => `<button class="btn btn-ghost justify-start px-2 font-normal ${red ? 'text-destructive' : ''}" onclick="${run}"><i data-lucide="${icon}"></i>${text}</button>`).join('')}</div></details>`
document.addEventListener('click', (e) => { document.querySelectorAll('details[name=menu][open]').forEach((d) => { if (!d.contains(e.target)) d.open = false }) })
/** Chips to narrow a list by tag; `run` gets the tag's place in `list`. */
const filterChips = (list, chosen, run) => list.map(([t, n], i) => `<button type="button" aria-pressed="${chosen === t}" onclick="${run}(${i})" class="btn btn-sm h-8 rounded-full ${chosen === t ? 'border border-primary bg-primary/10 text-primary' : 'btn-outline font-normal'}">${esc(t)} <span class="opacity-60">${n}</span></button>`).join('')

window.Q = { TYPES, esc, brief, tags, toggle, menu, filterChips, text, mount, answered, label: (t) => TYPES[t][0], icon: (t) => TYPES[t][1] }

/** The prototype bar for pages outside the staff app. */
window.protoBar = (extra = '') => `<div class="no-print flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-dashed border-primary/40 bg-primary/5 px-4 py-1.5 text-xs text-muted-foreground"><span class="font-medium text-foreground">Prototype</span>${extra}<span class="ml-auto flex gap-3"><a href="index.html" class="underline underline-offset-2">Daftar halaman</a><button class="underline underline-offset-2" onclick="S.reset()">Reset data</button></span></div>`
})()
