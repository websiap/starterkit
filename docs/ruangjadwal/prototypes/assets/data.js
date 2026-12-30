// Prototype data, roles, and domain rules (../SPEC.md), kept in localStorage so an action on one page shows on the
// others. "Reset data" in the prototype bar restores the seed. Prototype only: the real rules run in the Durable
// Object. Names and places are fictional. Bump the version in KEY when the seed's shape changes.
(() => {
const KEY = 'ruangjadwal-proto-v1'
const TODAY = '2026-12-30'

/** The app around the pages: its name, roles (the viewer switch), and sidebar (assets/shell.js). */
window.PROTO = {
  app: { name: 'RuangJadwal', tagline: 'Prototype', home: 'app-example.html' },
  roles: [
    { id: 'admin', label: 'Admin', user: { name: 'Admin Utama', detail: 'Admin' } },
    { id: 'staf', label: 'Staf', user: { name: 'Rina Staf', detail: 'Staf' } },
  ],
  nav: [
    { label: null, items: [
      { id: 'example', label: 'Contoh', icon: 'list', href: 'app-example.html' },
    ] },
    { label: 'Pengelolaan', roles: ['admin'], items: [
      { id: 'pengguna', label: 'Pengguna', icon: 'user-cog', href: '#' },
      { id: 'backup', label: 'Backup', icon: 'database-backup', href: '#' },
    ] },
  ],
}

function seed() {
  return {
    items: [
      { id: 1, name: 'Contoh pertama', status: 'aktif', createdAt: TODAY },
      { id: 2, name: 'Contoh kedua', status: 'arsip', createdAt: TODAY },
    ],
    next: { item: 3 },
  }
}

const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.items) return v } catch {} return seed() }
const db = load()
const save = () => localStorage.setItem(KEY, JSON.stringify(db))
const ui = (() => { try { return JSON.parse(localStorage.getItem(KEY + '-ui')) || {} } catch { return {} } })()
const saveUi = () => localStorage.setItem(KEY + '-ui', JSON.stringify(ui))

window.S = {
  db,
  today: TODAY,
  save,
  reset() { [KEY, KEY + '-ui'].forEach((k) => localStorage.removeItem(k)); location.reload() },
  get role() { return ui.role ?? window.PROTO.roles[0].id }, set role(r) { ui.role = r; saveUi() },
  /** A rule the server will enforce (SPEC §...): throw an Indonesian message, as the API would answer 400. */
  addItem(name) {
    name = String(name || '').trim()
    if (!name) throw new Error('Nama wajib diisi.')
    if (db.items.some((x) => x.name.toLowerCase() === name.toLowerCase())) throw new Error('Nama sudah dipakai.')
    const item = { id: db.next.item++, name, status: 'aktif', createdAt: TODAY }
    db.items.push(item); save()
    return item
  },
}
})()
