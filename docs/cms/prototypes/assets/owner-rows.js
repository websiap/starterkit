// A list of rows (the rows of a block, of a repeated field, of a gallery, or the fields inside a group): add, order by
// button or drag, duplicate, and delete with "Urungkan". Needs owner.js. The screen draws the row's inputs itself.
(() => {
const { db, esc, icon, dialog, sortable, moveIn } = window.O

/** Whether a value holds anything a person filled in: what is worth offering back after a delete. */
const filled = (v) => Array.isArray(v) ? v.some(filled) : v && typeof v === 'object' ? Object.values(v).some(filled) : v !== '' && v !== null && v !== undefined && v !== false

/** Deleted rows of each list, offered back in their place until the screen saves. */
let gone = new WeakMap()
const removedFrom = (items) => gone.get(items) || (gone.set(items, []), gone.get(items))
const forget = () => { gone = new WeakMap() }

const removed = (text, attrs) => `<li class="removed"><span>${text}</span><button type="button" class="btn outline sm" ${attrs}>Urungkan</button></li>`

/**
 * `body(item, i)` draws one row's inputs. `compact` puts the buttons beside a short body (a photo and its caption).
 * `name(item)` says what a deleted row held.
 */
function html({ id, items, noun, body, compact = false, addLabel, max = 100, name = () => '', fixed = () => false }) {
  const lower = noun.toLowerCase()
  const back = removedFrom(items)
  const holes = (at) => back.map((r, g) => Math.min(r.index, items.length) === at ? removed(`${esc(noun)} dihapus${name(r.item) ? `: “${esc(name(r.item))}”` : ''}.`, `data-row="undo" data-g="${g}"`) : '').join('')
  const row = (item, i) => {
    const n = `${lower} ${i + 1}`
    return `${holes(i)}<li class="sub ${compact ? 'compact' : ''}" data-sort data-i="${i}" role="group" aria-label="${esc(noun)} ${i + 1}">
      <div class="sub-head"><button type="button" class="handle" data-drag tabindex="-1" aria-hidden="true" title="Seret untuk memindahkan">${icon('grip')}</button><span class="label">${esc(noun)} ${i + 1}</span></div>
      <div class="sub-body">${body(item, i)}</div>
      <div class="row end sub-tools">
        <button type="button" class="btn sm" data-row="up" ${i ? '' : 'disabled'} aria-label="Naikkan ${esc(n)}">${icon('up')}Naik</button>
        <button type="button" class="btn sm" data-row="down" ${i < items.length - 1 ? '' : 'disabled'} aria-label="Turunkan ${esc(n)}">${icon('down')}Turun</button>
        <button type="button" class="btn sm icon" data-row="copy" title="Duplikat" aria-label="Duplikat ${esc(n)}" ${items.length >= max ? 'disabled' : ''}>${icon('copy')}</button>
        <button type="button" class="btn sm icon quiet-danger" data-row="remove" title="Hapus" aria-label="Hapus ${esc(n)}" ${fixed(item) ? 'disabled' : ''}>${icon('trash')}</button>
      </div></li>`
  }
  return `<div class="rows" data-rows="${esc(id)}"><ol class="items" data-list>${items.map(row).join('')}${holes(items.length)}</ol>
    <button type="button" class="btn outline sm" data-row="add" ${items.length >= max ? 'disabled' : ''}>${icon('plus')}${esc(addLabel || `Tambah ${lower}`)}</button>
    ${items.length >= max ? `<span class="hint">Paling banyak ${max} ${esc(lower)}.</span>` : ''}</div>`
}

/**
 * Wires the `.rows` element `host`. `blank()` makes a new row, or `add()` answers several at once. `changed(focus)` must
 * draw the screen again and then focus the selector it is given.
 */
function wire(host, { items, blank, add, changed, max = 100 }) {
  const at = (i, what) => `[data-rows="${host.dataset.rows}"] li[data-i="${i}"] ${what}`
  host.addEventListener('click', async (e) => {
    const button = e.target.closest('[data-row]')
    if (!button || button.closest('.rows') !== host) return
    const what = button.dataset.row, i = Number(button.closest('li[data-i]')?.dataset.i)
    let focus = ''
    if (what === 'add') {
      const added = add ? await add() : [blank()]
      if (!added?.length) return
      items.push(...added.slice(0, max - items.length))
      focus = at(items.length - 1, add ? '[data-row="remove"]' : 'input, textarea, select, button[data-pick]')
    } else if (what === 'up' || what === 'down') {
      const to = i + (what === 'up' ? -1 : 1)
      moveIn(items, i, to)
      focus = at(to, `[data-row="${what}"]:not(:disabled), [data-rows="${host.dataset.rows}"] li[data-i="${to}"] [data-row="copy"]`)
    } else if (what === 'copy') {
      items.splice(i + 1, 0, structuredClone(items[i]))
      focus = at(i + 1, '[data-row="copy"]')
    } else if (what === 'remove') {
      const [item] = items.splice(i, 1)
      if (filled(item)) {
        removedFrom(items).push({ item, index: i })
        focus = `[data-rows="${host.dataset.rows}"] [data-g="${removedFrom(items).length - 1}"]`
      } else focus = `[data-rows="${host.dataset.rows}"] [data-row="add"]`
    } else if (what === 'undo') {
      const [back] = removedFrom(items).splice(Number(button.dataset.g), 1)
      const to = Math.min(back.index, items.length)
      items.splice(to, 0, back.item)
      focus = at(to, '[data-row="remove"]')
    }
    changed(focus)
  })
  sortable(host.querySelector(':scope > [data-list]'), (from, to) => { moveIn(items, from, to); changed(at(to, '[data-row="copy"]')) })
}

/** Several pictures at once, for a gallery. Resolves with their IDs in the order of the library. */
const pickImages = async () => {
  let chosen = []
  await dialog({
    title: 'Pilih foto', wide: true, actions: [{ value: '', label: 'Batal' }, { value: 'add', label: 'Tambahkan', kind: 'primary' }],
    body: `<p class="small muted">Centang semua yang mau ditambahkan. Foto baru diunggah lewat Media.</p><div class="thumbs">${db.S.media.map((m) => `<label class="thumb"><img src="${m.url}" alt=""><span class="row"><input type="checkbox" value="${m.id}"> ${esc(m.name)}</span></label>`).join('')}</div>`,
    setup(el) { el.addEventListener('change', () => { chosen = [...el.querySelectorAll('input:checked')].map((c) => c.value) }) },
  }).then((answer) => { if (answer !== 'add') chosen = [] })
  return chosen
}

window.Rows = { html, wire, filled, forget, pickImages }
})()
