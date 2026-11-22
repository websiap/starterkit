// The app shell (src/ui/Shell.tsx, areas `separate`): sidebar with the plugin's groups, a top bar with breadcrumb,
// the palette's search box, the live-connection dot, and the theme toggle. A page puts its content in
// <main id="page" data-area="app|admin" data-page="..." data-title="..." [data-full]> and this file builds the rest.
// `data-full` gives the page the whole content area without padding (the inbox's list and reading pane).
(() => {
const { ALIASES, LABELS, EMAILS } = window.MAIL
const unread = (folder) => EMAILS.filter((e) => e.folder === folder && !e.read).length

const NAV = {
  app: [
    { label: null, items: [
      { id: 'inbox', label: 'Kotak masuk', icon: 'inbox', href: 'app-mail.html', badge: () => unread('inbox') },
      { id: 'starred', label: 'Berbintang', icon: 'star', href: 'app-mail.html?folder=starred' },
      { id: 'archive', label: 'Arsip', icon: 'archive', href: 'app-mail.html?folder=archive' },
      { id: 'trash', label: 'Sampah', icon: 'trash-2', href: 'app-mail.html?folder=trash' },
    ] },
    { label: 'Label', items: LABELS.map((l) => ({ id: 'label-' + l.id, label: l.name, dot: l.color, href: 'app-mail.html?label=' + l.id })) },
    { label: 'Kelola', items: [
      { id: 'alias', label: 'Alias', icon: 'at-sign', href: 'app-alias.html', badge: () => ALIASES.filter((a) => a.auto && a.enabled).length, badgeHint: 'alias otomatis' },
      { id: 'label', label: 'Label', icon: 'tags', href: 'app-label.html' },
      { id: 'telegram', label: 'Telegram', icon: 'send', href: 'app-telegram.html', phase: 'Fase 4' },
      { id: 'aturan', label: 'Aturan', icon: 'split', href: 'app-aturan.html', phase: 'Fase 5' },
    ] },
  ],
  admin: [
    { label: null, items: [
      { id: 'pengguna', label: 'Pengguna', icon: 'users', href: '#' },
      { id: 'pengaturan', label: 'Pengaturan', icon: 'settings', href: 'admin-pengaturan.html' },
      { id: 'backup', label: 'Backup', icon: 'database-backup', href: '#' },
    ] },
  ],
}
const USER = { name: 'Dimas Pratama', username: 'dimas', role: 'admin' }

document.addEventListener('DOMContentLoaded', () => {
  const page = document.getElementById('page')
  const area = page.dataset.area || 'app'
  const groups = NAV[area]
  const current = groups.flatMap((g) => g.items).find((i) => i.id === page.dataset.page)
  const badge = (i) => (typeof i.badge === 'function' ? i.badge() : i.badge) || ''
  const item = (i) => `<a href="${i.href}" data-active="${i.id === page.dataset.page}"
      class="flex h-8 w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0">
      ${i.dot ? `<span class="mx-1 size-2 shrink-0 rounded-full" style="background:${i.dot}"></span>` : `<i data-lucide="${i.icon}"></i>`}<span class="truncate">${i.label}</span>
      ${i.phase ? `<span class="ml-auto rounded border border-dashed px-1 text-[10px] text-muted-foreground">${i.phase}</span>` : ''}
      ${badge(i) ? `<span class="ml-auto rounded-md px-1 text-xs font-medium tabular-nums" ${i.badgeHint ? `title="${badge(i)} ${i.badgeHint}"` : ''}>${badge(i)}</span>` : ''}</a>`
  const other = area === 'app' ? ['admin-pengaturan.html', 'Buka admin', 'shield'] : ['app-mail.html', 'Buka aplikasi', 'inbox']
  const sidebar = `<aside id="sidebar" class="fixed inset-y-0 left-0 z-40 flex w-64 -translate-x-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform md:translate-x-0">
    <div class="flex flex-col gap-2 p-2">
      <a href="app-mail.html" class="flex h-12 items-center gap-2 rounded-md p-2 hover:bg-sidebar-accent">
        <div class="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground"><i data-lucide="mail" class="size-4"></i></div>
        <span class="grid leading-tight"><span class="truncate text-sm font-semibold">Mailbox</span><span class="truncate text-xs text-muted-foreground">${area === 'admin' ? 'Admin' : window.MAIL.DOMAIN}</span></span>
      </a>
    </div>
    <nav class="flex min-h-0 flex-1 flex-col gap-0 overflow-auto">${groups.map((g) => `<div class="relative flex w-full min-w-0 flex-col p-2">
      ${g.label ? `<div class="flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70">${g.label}</div>` : ''}
      <div class="flex flex-col gap-1">${g.items.map(item).join('')}</div></div>`).join('')}
    </nav>
    <div class="flex flex-col gap-2 p-2">
      <div class="group relative">
        <button class="flex h-12 w-full items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-sidebar-accent" onclick="this.nextElementSibling.hidden=!this.nextElementSibling.hidden">
          <span class="flex size-8 items-center justify-center rounded-lg bg-muted text-xs font-medium">DP</span>
          <span class="grid flex-1 leading-tight"><span class="truncate font-medium">${USER.name}</span><span class="truncate text-xs text-muted-foreground">${USER.username} · ${USER.role}</span></span>
          <i data-lucide="chevrons-up-down" class="ml-auto size-4"></i>
        </button>
        <div hidden class="absolute bottom-14 left-0 w-full rounded-md border bg-popover p-1 text-sm shadow-md">
          <a href="${other[0]}" class="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent [&>svg]:size-4"><i data-lucide="${other[2]}"></i>${other[1]}</a>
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
      <span class="hidden md:block">${area === 'admin' ? 'Admin' : 'Mailbox'}</span><i data-lucide="chevron-right" class="hidden size-3.5 md:block"></i>
      <span id="crumb" class="truncate font-normal text-foreground">${page.dataset.title || current?.label || ''}</span>
    </nav>
    <div class="ml-auto flex items-center gap-2">
      <button id="palette" class="hidden h-8 w-56 items-center gap-2 rounded-md border bg-muted/40 px-2.5 text-sm text-muted-foreground hover:bg-muted lg:flex"><i data-lucide="search" class="size-4"></i>Cari<kbd class="ml-auto rounded border bg-background px-1.5 text-[10px]">⌘K</kbd></button>
      ${area === 'app' ? `<span id="live" class="hidden items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs text-muted-foreground sm:flex" title="WebSocket ke Durable Object"><span class="size-2 rounded-full bg-success"></span>Langsung</span>` : ''}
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
  paletteSetup()
  P.icons()
})

// The command palette (Ctrl/⌘+K): sidebar pages plus mail found by the plugin's `search` (SPEC "Pages").
function paletteSetup() {
  document.body.insertAdjacentHTML('beforeend', `<div id="cmdk" data-overlay hidden class="fixed inset-0 z-50 bg-black/40 p-4 pt-[12vh]">
    <div class="mx-auto max-w-lg overflow-hidden rounded-xl border bg-popover shadow-2xl">
      <div class="flex items-center gap-2 border-b px-3"><i data-lucide="search" class="size-4 text-muted-foreground"></i><input id="cmdq" class="h-11 flex-1 bg-transparent text-sm outline-none" placeholder="Cari halaman atau email…"></div>
      <div id="cmdr" class="max-h-80 overflow-auto p-1 text-sm"></div>
      <div class="border-t px-3 py-2 text-[11px] text-muted-foreground">Email dicari lewat indeks FTS5, hanya milik akun ini.</div>
    </div></div>`)
  const pages = Object.values(NAV).flat().flatMap((g) => g.items)
  const render = () => {
    const q = document.getElementById('cmdq').value.trim().toLowerCase()
    const ps = pages.filter((p) => !q || p.label.toLowerCase().includes(q)).slice(0, 6)
    const ms = q.length >= 2 ? EMAILS.filter((e) => (e.subject + e.from.name + e.snippet).toLowerCase().includes(q)).slice(0, 6) : []
    document.getElementById('cmdr').innerHTML =
      `<div class="px-2 py-1.5 text-xs text-muted-foreground">Halaman</div>` + ps.map((p) => `<a href="${p.href}" class="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent [&>svg]:size-4">${p.dot ? `<span class="size-2 rounded-full" style="background:${p.dot}"></span>` : `<i data-lucide="${p.icon}"></i>`}${p.label}</a>`).join('') +
      (ms.length ? `<div class="px-2 py-1.5 text-xs text-muted-foreground">Email</div>` + ms.map((e) => `<a href="app-mail.html?folder=${e.folder}&open=${e.id}" class="flex flex-col rounded-sm px-2 py-1.5 hover:bg-accent"><span class="truncate font-medium">${P.esc(e.subject)}</span><span class="truncate text-xs text-muted-foreground">${P.esc(e.from.name)} · ${e.time}</span></a>`).join('') : '')
    P.icons()
  }
  const open = () => { P.open('cmdk'); document.getElementById('cmdq').value = ''; render(); setTimeout(() => document.getElementById('cmdq').focus()) }
  document.getElementById('cmdq').addEventListener('input', render)
  document.getElementById('palette')?.addEventListener('click', open)
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open() } })
}
})()
