// The app shell (src/ui/Shell.tsx, areas `combined`): one sidebar with the plugin's entries and the starter's admin
// entries, a top bar with breadcrumb, the palette's search box, the live dot, and the theme toggle. A page puts its
// content in <main id="page" data-page="..." data-title="..." [data-full]> and this file builds the rest.
// Prototype only: "Lihat sebagai" in the account menu switches between admin, editor, and viewer.
(() => {
const { S, byId, initials } = window.FAM
const ROLES = {
  admin: { account: S.accounts[0], label: 'Admin' },
  editor: { account: S.accounts[1], label: 'Anggota · boleh edit' },
  viewer: { account: S.accounts[2], label: 'Anggota · hanya lihat' },
}
const role = localStorage.getItem('silsilah-proto-role') || 'admin'
const acc = ROLES[role].account
window.ROLE = role
window.ACC = acc
const meOverride = localStorage.getItem('silsilah-proto-me-' + role)
window.ME = meOverride === null ? acc.person : meOverride || null
window.CAN_EDIT = role !== 'viewer'
window.TERM = localStorage.getItem('silsilah-proto-term') || 'id'

const NAV = [
  { label: null, items: [
    { id: 'pohon', label: 'Pohon', icon: 'network', href: 'app-pohon.html' },
    { id: 'orang', label: 'Orang', icon: 'users-round', href: 'app-orang.html', badge: () => S.people.length },
    { id: 'riwayat', label: 'Riwayat', icon: 'history', href: 'app-riwayat.html' },
    { id: 'transfer', label: 'Impor & ekspor', icon: 'arrow-down-up', href: 'app-impor-ekspor.html' },
  ] },
  { label: 'Admin', admin: true, items: [
    { id: 'anggota', label: 'Anggota', icon: 'user-round-check', href: 'app-anggota.html' },
    { id: 'pengguna', label: 'Pengguna', icon: 'users', href: '#', starter: true },
    { id: 'pengaturan', label: 'Pengaturan', icon: 'settings', href: 'admin-pengaturan.html' },
    { id: 'backup', label: 'Backup', icon: 'database-backup', href: '#', starter: true },
  ] },
]

document.addEventListener('DOMContentLoaded', () => {
  const page = document.getElementById('page')
  const groups = NAV.filter((g) => !g.admin || role === 'admin')
  const current = groups.flatMap((g) => g.items).find((i) => i.id === page.dataset.page)
  const badge = (i) => (typeof i.badge === 'function' ? i.badge() : i.badge) || ''
  const item = (i) => `<a href="${i.href}" data-active="${i.id === page.dataset.page}" ${i.starter ? 'title="Halaman starter, tidak dibuat di prototipe ini"' : ''}
      class="flex h-8 w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0">
      <i data-lucide="${i.icon}"></i><span class="truncate">${i.label}</span>
      ${i.starter ? `<span class="ml-auto rounded border border-dashed px-1 text-[10px] text-muted-foreground">starter</span>` : ''}
      ${badge(i) ? `<span class="ml-auto rounded-md px-1 text-xs font-medium tabular-nums">${badge(i)}</span>` : ''}</a>`
  const sidebar = `<aside id="sidebar" class="fixed inset-y-0 left-0 z-40 flex w-64 -translate-x-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform md:translate-x-0">
    <div class="flex flex-col gap-2 p-2">
      <a href="app-pohon.html" class="flex h-12 items-center gap-2 rounded-md p-2 hover:bg-sidebar-accent">
        <div class="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground"><i data-lucide="tree-deciduous" class="size-4"></i></div>
        <span class="grid leading-tight"><span class="truncate text-sm font-semibold">Silsilah</span><span class="truncate text-xs text-muted-foreground">${P.esc(S.title)}</span></span>
      </a>
    </div>
    <nav class="flex min-h-0 flex-1 flex-col gap-0 overflow-auto">${groups.map((g) => `<div class="relative flex w-full min-w-0 flex-col p-2">
      ${g.label ? `<div class="flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70">${g.label}</div>` : ''}
      <div class="flex flex-col gap-1">${g.items.map(item).join('')}</div></div>`).join('')}
    </nav>
    <div class="flex flex-col gap-2 p-2">
      <div class="relative">
        <button class="flex h-12 w-full items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-sidebar-accent" onclick="this.nextElementSibling.hidden=!this.nextElementSibling.hidden">
          <span class="flex size-8 items-center justify-center rounded-lg bg-muted text-xs font-medium">${initials(acc.name)}</span>
          <span class="grid flex-1 leading-tight"><span class="truncate font-medium">${acc.name}</span><span class="truncate text-xs text-muted-foreground">${ROLES[role].label}</span></span>
          <i data-lucide="chevrons-up-down" class="ml-auto size-4"></i>
        </button>
        <div hidden class="absolute bottom-14 left-0 w-full rounded-md border bg-popover p-1 text-sm shadow-md">
          <div class="px-2 py-1.5 text-xs text-muted-foreground">Prototipe: lihat sebagai</div>
          ${Object.entries(ROLES).map(([k, r]) => `<button onclick="localStorage.setItem('silsilah-proto-role','${k}');location.reload()" class="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-accent [&>svg]:size-4"><i data-lucide="${k === role ? 'circle-dot' : 'circle'}"></i>${r.account.name} <span class="ml-auto text-xs text-muted-foreground">${r.label.replace('Anggota · ', '')}</span></button>`).join('')}
          <div class="my-1 h-px bg-border"></div>
          <a href="#" class="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent [&>svg]:size-4"><i data-lucide="user-round"></i>Profil</a>
          <a href="masuk.html" class="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent [&>svg]:size-4"><i data-lucide="log-out"></i>Keluar</a>
        </div>
      </div>
    </div>
  </aside>
  <div id="scrim" class="fixed inset-0 z-30 bg-black/50 md:hidden" hidden></div>`
  const header = `<header class="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
    <button id="toggle" class="btn btn-ghost btn-icon -ml-1 size-7" aria-label="Buka menu"><i data-lucide="panel-left"></i></button>
    <span class="mr-2 h-4 w-px bg-border"></span>
    <nav aria-label="breadcrumb" class="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      <span class="hidden md:block">Silsilah</span><i data-lucide="chevron-right" class="hidden size-3.5 md:block"></i>
      <span id="crumb" class="truncate font-normal text-foreground">${page.dataset.title || current?.label || ''}</span>
    </nav>
    <div class="ml-auto flex items-center gap-2">
      ${!window.CAN_EDIT ? `<span class="badge badge-secondary hidden sm:inline-flex" title="Minta admin memberi akses edit"><i data-lucide="eye"></i>Hanya lihat</span>` : ''}
      <button id="palette" class="hidden h-8 w-56 items-center gap-2 rounded-md border bg-muted/40 px-2.5 text-sm text-muted-foreground hover:bg-muted lg:flex"><i data-lucide="search" class="size-4"></i>Cari orang<kbd class="ml-auto rounded border bg-background px-1.5 text-[10px]">⌘K</kbd></button>
      <span id="live" class="hidden items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs text-muted-foreground sm:flex" title="WebSocket ke Durable Object"><span class="size-2 rounded-full bg-success"></span>Langsung</span>
      <button class="btn btn-ghost btn-icon size-8" aria-label="Tema" onclick="document.documentElement.classList.toggle('dark')"><i data-lucide="sun-moon"></i></button>
    </div>
  </header>`

  const wrapper = document.createElement('div')
  wrapper.className = 'flex min-h-svh flex-col md:pl-64'
  wrapper.innerHTML = header
  if (page.hasAttribute('data-full')) page.classList.add('flex', 'min-h-0', 'w-full', 'flex-1', 'h-[calc(100svh-3.5rem)]')
  else page.classList.add('w-full', 'min-w-0', 'max-w-[1200px]', 'p-5', 'pb-12', 'md:p-8')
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
  paletteSetup(groups)
  P.icons()
})

// The command palette (Ctrl/⌘+K): sidebar pages plus people found by the plugin's `search`.
function paletteSetup(groups) {
  document.body.insertAdjacentHTML('beforeend', `<div id="cmdk" data-overlay hidden class="fixed inset-0 z-50 bg-black/40 p-4 pt-[12vh]">
    <div class="mx-auto max-w-lg overflow-hidden rounded-xl border bg-popover shadow-2xl">
      <div class="flex items-center gap-2 border-b px-3"><i data-lucide="search" class="size-4 text-muted-foreground"></i><input id="cmdq" class="h-11 flex-1 bg-transparent text-sm outline-none" placeholder="Cari halaman atau orang…"></div>
      <div id="cmdr" class="max-h-80 overflow-auto p-1 text-sm"></div>
    </div></div>`)
  const pages = groups.flatMap((g) => g.items).filter((p) => !p.starter)
  const render = () => {
    const q = document.getElementById('cmdq').value.trim().toLowerCase()
    const ps = pages.filter((p) => !q || p.label.toLowerCase().includes(q)).slice(0, 6)
    const people = q.length >= 2 ? S.people.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 8) : []
    document.getElementById('cmdr').innerHTML =
      `<div class="px-2 py-1.5 text-xs text-muted-foreground">Halaman</div>` + ps.map((p) => `<a href="${p.href}" class="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent [&>svg]:size-4"><i data-lucide="${p.icon}"></i>${p.label}</a>`).join('') +
      (people.length ? `<div class="px-2 py-1.5 text-xs text-muted-foreground">Orang</div>` + people.map((p) => `<a href="app-pohon.html?p=${p.id}" class="flex items-center justify-between gap-2 rounded-sm px-2 py-1.5 hover:bg-accent"><span class="truncate font-medium">${P.esc(p.name)}</span><span class="text-xs text-muted-foreground">${FAM.kinship(window.ME, p.id, window.TERM) || ''} · ${FAM.life(p)}</span></a>`).join('') : '')
    P.icons()
  }
  const open = () => { P.open('cmdk'); document.getElementById('cmdq').value = ''; render(); setTimeout(() => document.getElementById('cmdq').focus()) }
  document.getElementById('cmdq').addEventListener('input', render)
  document.getElementById('palette')?.addEventListener('click', open)
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open() } })
}
})()
