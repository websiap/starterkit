// The internal app shell (src/ui/Shell.tsx with `areas: 'combined'`): sidebar with the project's groups, the admin
// entries under "Pengelolaan" for administrators only, a top bar with breadcrumb, and the page in the content area.
// A page puts its content in <main id="page" data-page="..." data-role="admin|cs|member">; this file builds the rest.
const ORG = 'Yayasan Amal Sejahtera'

const NAV = {
  staff: [
    { label: null, items: [
      { id: 'beranda', label: 'Beranda', icon: 'layout-dashboard', href: 'app-beranda.html' },
      { id: 'kampanye', label: 'Kampanye', icon: 'heart-handshake', href: 'app-kampanye.html' },
      { id: 'tugas', label: 'Tindak lanjut', icon: 'message-circle', href: 'app-tugas.html', badge: 5 },
      { id: 'kontak', label: 'Kontak & grup', icon: 'contact', href: 'app-kontak.html' },
      { id: 'laporan', label: 'Laporan', icon: 'chart-column', href: 'app-laporan.html' },
      // CS records WhatsApp number matches (DESIGN §2); administrators reach the same tab from Verifikasi.
      { id: 'verifikasi', label: 'Verifikasi nomor', icon: 'badge-check', href: 'app-verifikasi.html#nomor', csOnly: true },
    ] },
  ],
  admin: [
    { label: 'Pengelolaan', items: [
      { id: 'payout', label: 'Payout penggalang', icon: 'hand-coins', href: 'app-payout.html', badge: 3 },
      { id: 'verifikasi', label: 'Verifikasi', icon: 'badge-check', href: 'app-verifikasi.html' },
      { id: 'impor', label: 'Impor & ekspor', icon: 'file-spreadsheet', href: 'app-impor.html' },
      { id: 'pengguna', label: 'Pengguna', icon: 'users', href: '#' },
      { id: 'pengaturan', label: 'Pengaturan', icon: 'settings', href: 'app-pengaturan.html' },
      { id: 'backup', label: 'Backup', icon: 'database-backup', href: '#' },
    ] },
  ],
  member: [
    { label: null, items: [
      { id: 'beranda', label: 'Beranda', icon: 'layout-dashboard', href: 'app-member.html' },
      { id: 'donasi-saya', label: 'Donasi saya', icon: 'receipt-text', href: 'app-member.html#donasi' },
      { id: 'penggalangan', label: 'Penggalangan', icon: 'megaphone', href: 'app-member.html#penggalangan' },
      { id: 'profil', label: 'Profil & verifikasi', icon: 'id-card', href: 'app-member.html#profil' },
    ] },
  ],
}
const USERS = {
  admin: { name: 'Fatimah Zahra', role: 'Administrator' },
  cs: { name: 'Aisyah Putri', role: 'Member · CS' },
  member: { name: 'Rina Wulandari', role: 'Member' },
}

document.addEventListener('DOMContentLoaded', () => {
  const page = document.getElementById('page')
  const role = page.dataset.role || 'admin'
  const groups = (role === 'member' ? NAV.member : role === 'admin' ? [...NAV.staff, ...NAV.admin] : NAV.staff)
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.csOnly || role === 'cs') }))
  const user = USERS[role]
  const current = groups.flatMap((g) => g.items).find((i) => i.id === page.dataset.page)
  const initials = user.name.split(' ').map((w) => w[0]).slice(0, 2).join('')

  // The CS sees their own open tasks; an administrator sees the whole team's.
  const badge = (i) => i.id === 'tugas' ? (role === 'admin' ? 14 : 5) : i.badge
  const item = (i) => `<a href="${i.href}" data-active="${i.id === page.dataset.page}"
      class="flex h-8 w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0">
      <i data-lucide="${i.icon}"></i><span class="truncate">${i.label}</span>
      ${badge(i) ? `<span class="ml-auto rounded-md px-1 text-xs font-medium tabular-nums">${badge(i)}</span>` : ''}</a>`
  const sidebar = `<aside id="sidebar" class="fixed inset-y-0 left-0 z-40 flex w-64 -translate-x-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform md:translate-x-0">
    <div class="flex flex-col gap-2 p-2">
      <a href="app-beranda.html" class="flex h-12 items-center gap-2 rounded-md p-2 hover:bg-sidebar-accent">
        <div class="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground">${ORG[0]}</div>
        <span class="truncate text-sm font-semibold">${ORG}</span>
      </a>
    </div>
    <nav class="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">${groups.map((g) => `<div class="relative flex w-full min-w-0 flex-col p-2">
      ${g.label ? `<div class="flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70">${g.label}</div>` : ''}
      <div class="flex flex-col gap-1">${g.items.map(item).join('')}</div></div>`).join('')}
      <div class="relative mt-auto flex w-full min-w-0 flex-col p-2"><div class="flex flex-col gap-1">
        <a href="pub-beranda.html" class="flex h-8 items-center gap-2 rounded-md p-2 text-sm hover:bg-sidebar-accent [&>svg]:size-4"><i data-lucide="globe"></i>Lihat situs<i data-lucide="external-link" class="ml-auto size-3.5 opacity-60"></i></a>
      </div></div>
    </nav>
    <div class="flex flex-col gap-2 p-2">
      <button class="flex h-12 w-full items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-sidebar-accent">
        <span class="flex size-8 items-center justify-center rounded-lg bg-muted text-xs font-medium">${initials}</span>
        <span class="grid flex-1 leading-tight"><span class="truncate font-medium">${user.name}</span><span class="truncate text-xs text-muted-foreground">${user.role}</span></span>
        <i data-lucide="chevrons-up-down" class="ml-auto size-4"></i>
      </button>
    </div>
  </aside>
  <div id="scrim" class="fixed inset-0 z-30 bg-black/50 md:hidden" hidden></div>`
  const header = `<header class="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
    <button id="toggle" class="btn btn-ghost btn-icon -ml-1 size-7" aria-label="Buka menu"><i data-lucide="panel-left"></i></button>
    <span class="mr-2 h-4 w-px bg-border"></span>
    <nav aria-label="breadcrumb" class="flex items-center gap-1.5 text-sm text-muted-foreground">
      <span class="hidden md:block">Aplikasi</span><i data-lucide="chevron-right" class="hidden size-3.5 md:block"></i>
      <span class="font-normal text-foreground">${page.dataset.title || current?.label || ''}</span>
    </nav>
    <div class="ml-auto flex items-center gap-2">
      <button class="btn btn-ghost btn-icon size-8" aria-label="Tema" onclick="document.documentElement.classList.toggle('dark')"><i data-lucide="sun-moon"></i></button>
    </div>
  </header>`

  const wrapper = document.createElement('div')
  wrapper.className = 'min-h-svh md:pl-64'
  wrapper.innerHTML = header
  page.classList.add('w-full', 'min-w-0', 'max-w-[1440px]', 'p-5', 'pb-12', 'md:p-8')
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
  P.icons()
})
