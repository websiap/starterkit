// The internal app shell (src/ui/Shell.tsx with `areas: 'combined'`): sidebar, top bar with breadcrumb, the central
// admin's branch picker (SPEC §2), and a prototype bar to switch the viewer (Pusat / Cabang / Guru).
// A page puts its content in <main id="page" data-page="..." data-title="..."> and defines window.render(),
// called again when the viewer or the branch changes.
const ORG = 'Bimbel Cahaya Ilmu'
const NAV = [
  { label: null, items: [
    { id: 'beranda', label: 'Beranda', icon: 'layout-dashboard', href: 'app-beranda.html' },
    { id: 'siswa', label: 'Siswa', icon: 'graduation-cap', href: 'app-siswa.html' },
    { id: 'guru', label: 'Guru', icon: 'users', href: 'app-guru.html' },
    { id: 'jadwal', label: 'Jadwal', icon: 'calendar-days', href: 'app-jadwal.html' },
    { id: 'kehadiran', label: 'Kehadiran siswa', icon: 'clipboard-check', href: 'app-kehadiran.html' },
    { id: 'presensi', label: 'Presensi guru', icon: 'scan-qr-code', href: 'app-presensi.html' },
  ] },
  { label: 'Keuangan', items: [
    { id: 'tagihan', label: 'Tagihan', icon: 'receipt-text', href: 'app-tagihan.html' },
    { id: 'transfer', label: 'Transfer', icon: 'arrow-down-to-line', href: 'app-transfer.html', only: () => S.db.settings.verifyTransfers || S.waiting().length },
    { id: 'kas', label: 'Buku kas', icon: 'wallet', href: 'app-kas.html' },
  ] },
  { label: 'Pengelolaan', pusat: true, items: [
    { id: 'program', label: 'Program & harga', icon: 'layers', href: 'app-program.html' },
    { id: 'pengaturan', label: 'Cabang & pengaturan', icon: 'building-2', href: 'app-pengaturan.html' },
    { id: 'audit', label: 'Audit log', icon: 'history', href: 'app-audit.html' },
    { id: 'pengguna', label: 'Pengguna', icon: 'user-cog', href: '#' },
    { id: 'backup', label: 'Backup', icon: 'database-backup', href: '#' },
  ] },
]
const USERS = { pusat: { name: 'Admin Pusat', role: 'Admin Pusat · admin' }, cabang: { name: 'Rina Kasir', role: 'Admin Cabang · Ponokawan' } }

document.addEventListener('DOMContentLoaded', () => {
  const page = document.getElementById('page')
  if (!page) return // guru.html has its own frame and only uses window.UI
  if (S.role === 'guru') { location.href = 'guru.html'; return }
  const role = S.role
  const groups = NAV.filter((g) => !g.pusat || role === 'pusat')
  const current = groups.flatMap((g) => g.items).find((i) => i.id === page.dataset.page)
  const user = USERS[role]
  const item = (i) => `<a href="${i.href}" data-active="${i.id === page.dataset.page}"
      class="flex h-8 w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0">
      <i data-lucide="${i.icon}"></i><span class="truncate">${i.label}</span></a>`
  const sidebar = `<aside id="sidebar" class="no-print fixed inset-y-0 left-0 z-40 flex w-64 -translate-x-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform md:translate-x-0">
    <div class="flex flex-col gap-2 p-2">
      <a href="app-beranda.html" class="flex h-12 items-center gap-2 rounded-md p-2 hover:bg-sidebar-accent">
        <div class="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground">C</div>
        <span class="grid leading-tight"><span class="truncate text-sm font-semibold">${ORG}</span><span class="truncate text-xs text-muted-foreground">Bimbel</span></span>
      </a>
    </div>
    <nav class="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">${groups.map((g) => `<div class="relative flex w-full min-w-0 flex-col p-2">
      ${g.label ? `<div class="flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70">${g.label}</div>` : ''}
      <div class="flex flex-col gap-1">${g.items.filter((i) => i.only?.() !== 0 && i.only?.() !== false).map(item).join('')}</div></div>`).join('')}
    </nav>
    <div class="flex flex-col gap-2 p-2">
      <button class="flex h-12 w-full items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-sidebar-accent">
        <span class="flex size-8 items-center justify-center rounded-lg bg-muted text-xs font-medium">${user.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
        <span class="grid flex-1 leading-tight"><span class="truncate font-medium">${user.name}</span><span class="truncate text-xs text-muted-foreground">${user.role}</span></span>
        <i data-lucide="chevrons-up-down" class="ml-auto size-4"></i>
      </button>
    </div>
  </aside>
  <div id="scrim" class="no-print fixed inset-0 z-30 bg-black/50 md:hidden" hidden></div>`

  const picker = role === 'pusat'
    ? `<select id="branchPicker" class="input h-8 w-auto max-w-48 py-0 text-sm" aria-label="Cabang">
        <option value="0">Semua cabang</option>${S.db.branches.map((b) => `<option value="${b.id}" ${S.branch === b.id ? 'selected' : ''}>${b.name}${b.active ? '' : ' (nonaktif)'}</option>`).join('')}</select>`
    : `<span class="badge badge-secondary"><i data-lucide="building-2"></i>${S.branchName(1)}</span>`
  const header = `<div class="no-print flex flex-wrap items-center gap-2 border-b border-dashed border-primary/40 bg-primary/5 px-4 py-1.5 text-xs text-muted-foreground">
      <span class="font-medium text-foreground">Prototype</span> · lihat sebagai
      <span class="tabs-list h-7" role="tablist">${[['pusat', 'Admin Pusat'], ['cabang', 'Admin Cabang'], ['guru', 'Guru (HP)']].map(([r, l]) => `<button class="tabs-trigger px-2 py-0 text-xs" data-role="${r}" aria-selected="${r === role}">${l}</button>`).join('')}</span>
      <span class="flex items-center gap-1" title="Setiap malam yang dilewati menjalankan tagihan otomatis dan denda"><span class="font-medium text-foreground" id="protoDate">${UI.date(S.TODAY)}</span>
        ${[[1, '+1 hari'], [7, '+7 hari']].map(([n, l]) => `<button class="rounded border bg-background px-1.5 py-0.5" data-advance="${n}">${l}</button>`).join('')}<button class="rounded border bg-background px-1.5 py-0.5" data-advance="month">Tgl 1 berikutnya</button></span>
      <a href="fase-c.html" class="ml-auto underline underline-offset-2">Panduan fase C</a>
      <a href="index.html" class="underline underline-offset-2">Daftar halaman</a>
      <button id="resetData" class="underline underline-offset-2">Reset data</button>
    </div>
    <header class="no-print sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
    <button id="toggle" class="btn btn-ghost btn-icon -ml-1 size-7" aria-label="Buka menu"><i data-lucide="panel-left"></i></button>
    <span class="mr-2 h-4 w-px bg-border"></span>
    <nav aria-label="breadcrumb" class="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      <span class="hidden md:block">Aplikasi</span><i data-lucide="chevron-right" class="hidden size-3.5 md:block"></i>
      <span class="truncate font-normal text-foreground">${page.dataset.title || current?.label || ''}</span>
    </nav>
    <div class="ml-auto flex items-center gap-2">${picker}
      <button class="btn btn-ghost btn-icon size-8" aria-label="Tema" onclick="document.documentElement.classList.toggle('dark')"><i data-lucide="sun-moon"></i></button>
    </div>
  </header>`

  const wrapper = document.createElement('div')
  wrapper.className = 'min-h-svh md:pl-64 print:pl-0'
  wrapper.innerHTML = header
  page.classList.add('w-full', 'min-w-0', 'max-w-[1440px]', 'p-5', 'pb-12', 'md:p-8', 'print:p-0')
  page.before(wrapper)
  wrapper.append(page)
  wrapper.insertAdjacentHTML('beforebegin', sidebar)

  const aside = document.getElementById('sidebar'), scrim = document.getElementById('scrim')
  const setOpen = (open) => { aside.classList.toggle('-translate-x-full', !open); scrim.hidden = !open }
  document.getElementById('toggle').addEventListener('click', () => {
    if (window.matchMedia('(min-width: 768px)').matches) { aside.classList.toggle('md:translate-x-0'); aside.classList.toggle('md:-translate-x-full'); wrapper.classList.toggle('md:pl-64') }
    else setOpen(aside.classList.contains('-translate-x-full'))
  })
  scrim.addEventListener('click', () => setOpen(false))
  document.querySelectorAll('[data-role]').forEach((b) => b.addEventListener('click', () => { S.role = b.dataset.role; location.reload() }))
  document.querySelectorAll('[data-advance]').forEach((b) => b.addEventListener('click', () => {
    const next = S.mAdd(S.TODAY.slice(0, 7), 1) + '-01', r = S.advance(b.dataset.advance === 'month' ? Math.round((Date.parse(next) - Date.parse(S.TODAY)) / 864e5) : +b.dataset.advance)
    sessionStorage.setItem('proto-toast', `${UI.date(S.db.today)}. ${r.invoices} tagihan otomatis${r.late ? `, ${r.late} denda` : ''} terbit.`); location.reload()
  }))
  const said = sessionStorage.getItem('proto-toast'); if (said) { sessionStorage.removeItem('proto-toast'); setTimeout(() => P.toast(said), 50) }
  document.getElementById('resetData').addEventListener('click', () => S.reset())
  document.getElementById('branchPicker')?.addEventListener('change', (e) => { S.branch = Number(e.target.value); window.render?.(); P.icons() })
  if (page.dataset.pusatOnly && role !== 'pusat') {
    page.innerHTML = `<div class="mx-auto max-w-md space-y-3 py-16 text-center"><i data-lucide="shield-x" class="mx-auto size-10 text-muted-foreground"></i>
      <h1 class="text-xl font-semibold">Tidak punya akses</h1><p class="text-sm text-muted-foreground">Halaman ini khusus Admin Pusat. Server menjawab 403 untuk API-nya.</p></div>`
  } else window.render?.()
  P.icons()
})

/** Shared bits for pages. */
window.UI = {
  esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
  date: (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-',
  statusBadge: (s) => ({ aktif: '<span class="badge badge-success">Aktif</span>', cuti: '<span class="badge badge-warning">Cuti</span>', keluar: '<span class="badge badge-outline">Keluar</span>' })[s],
  billBadge: (s) => ({ lunas: '<span class="badge badge-success">Lunas</span>', belum_bayar: '<span class="badge badge-warning">Belum bayar</span>', sebagian: '<span class="badge badge-secondary">Sebagian</span>', batal: '<span class="badge badge-outline">Batal</span>' })[s],
  needBranch: () => S.branch ? '' : '<p class="proto-note">Pilih satu cabang di bilah atas untuk menambah data. "Semua cabang" hanya untuk melihat.</p>',
  /** A right-side sheet; content filled by the page. */
  sheet: (id, title, body, foot = '') => `<div id="${id}" data-overlay class="fixed inset-0 z-50 bg-black/50" hidden>
    <div class="absolute inset-y-0 right-0 flex w-full max-w-lg flex-col bg-background shadow-lg">
      <div class="flex items-center justify-between border-b p-4"><h2 class="font-semibold">${title}</h2><button class="btn btn-ghost btn-icon size-8" data-close aria-label="Tutup"><i data-lucide="x"></i></button></div>
      <div class="flex-1 space-y-4 overflow-auto p-4" data-body>${body}</div>
      ${foot ? `<div class="flex justify-end gap-2 border-t p-4" data-foot>${foot}</div>` : ''}
    </div></div>`,
  dialog: (id, title, body, foot = '') => `<div id="${id}" data-overlay class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" hidden>
    <div class="w-full max-w-lg space-y-4 rounded-xl border bg-background p-6 shadow-lg">
      <div class="flex items-start justify-between gap-4"><h2 class="text-lg font-semibold">${title}</h2><button class="btn btn-ghost btn-icon size-8 -mt-1 -mr-2" data-close aria-label="Tutup"><i data-lucide="x"></i></button></div>
      <div class="space-y-4" data-body>${body}</div>
      ${foot ? `<div class="flex flex-wrap justify-end gap-2" data-foot>${foot}</div>` : ''}
    </div></div>`,
  field: (label, input, hint = '') => `<div class="space-y-2"><label class="label">${label}</label>${input}${hint ? `<p class="text-xs text-muted-foreground">${hint}</p>` : ''}</div>`,
  head: (title, desc, actions = '') => `<div class="flex flex-wrap items-start justify-between gap-4"><div class="min-w-0 space-y-1"><h1 class="text-2xl font-semibold tracking-tight">${title}</h1><p class="text-sm text-muted-foreground">${desc}</p></div><div class="flex flex-wrap gap-2">${actions}</div></div>`,
}
