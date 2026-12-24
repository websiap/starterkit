// The internal app shell (src/ui/Shell.tsx with `areas: 'combined'`): sidebar, top bar with breadcrumb, and a
// prototype bar to switch the viewer between the roles of window.PROTO (assets/data.js).
// A page puts its content in <main id="page" data-page="..." data-title="..."> and defines window.render(), which
// fills it. `data-roles="admin staf"` on that <main> limits the page to those roles; `roles: [...]` on a group or
// an item of PROTO.nav hides it from the others. A role with `href` opens that page instead of the app (a member's
// own phone screen, say).

document.addEventListener('DOMContentLoaded', () => {
  const page = document.getElementById('page')
  if (!page) return // a page of the public site: assets/situs.js draws its frame
  const role = PROTO.roles.find((r) => r.id === S.role) ?? PROTO.roles[0]
  if (role.href) { location.href = role.href; return }
  const allowed = (x) => !x.roles || x.roles.includes(role.id)
  const groups = PROTO.nav.filter(allowed).map((g) => ({ ...g, items: g.items.filter(allowed) })).filter((g) => g.items.length)
  const current = groups.flatMap((g) => g.items).find((i) => i.id === page.dataset.page)
  const user = role.user
  const item = (i) => `<a href="${i.href}" data-active="${i.id === page.dataset.page}"
      class="flex h-8 w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0">
      <i data-lucide="${i.icon}"></i><span class="truncate">${i.label}</span></a>`
  const sidebar = `<aside id="sidebar" class="no-print fixed inset-y-0 left-0 z-40 flex w-64 -translate-x-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform md:translate-x-0">
    <div class="flex flex-col gap-2 p-2">
      <a href="${PROTO.app.home}" class="flex h-12 items-center gap-2 rounded-md p-2 hover:bg-sidebar-accent">
        <div class="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground">${PROTO.app.name[0]}</div>
        <span class="grid leading-tight"><span class="truncate text-sm font-semibold">${PROTO.app.name}</span><span class="truncate text-xs text-muted-foreground">${PROTO.app.tagline ?? ''}</span></span>
      </a>
    </div>
    <nav class="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">${groups.map((g) => `<div class="relative flex w-full min-w-0 flex-col p-2">
      ${g.label ? `<div class="flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70">${g.label}</div>` : ''}
      <div class="flex flex-col gap-1">${g.items.map(item).join('')}</div></div>`).join('')}
    </nav>
    <div class="flex flex-col gap-2 p-2">
      <button class="flex h-12 w-full items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-sidebar-accent">
        <span class="flex size-8 items-center justify-center rounded-lg bg-muted text-xs font-medium">${user.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
        <span class="grid flex-1 leading-tight"><span class="truncate font-medium">${user.name}</span><span class="truncate text-xs text-muted-foreground">${user.detail}</span></span>
        <i data-lucide="chevrons-up-down" class="ml-auto size-4"></i>
      </button>
    </div>
  </aside>
  <div id="scrim" class="no-print fixed inset-0 z-30 bg-black/50 md:hidden" hidden></div>`

  const header = `<div class="no-print flex flex-wrap items-center gap-2 border-b border-dashed border-primary/40 bg-primary/5 px-4 py-1.5 text-xs text-muted-foreground">
      ${UI.viewer()}
    </div>
    <header class="no-print sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
    <button id="toggle" class="btn btn-ghost btn-icon -ml-1 size-7" aria-label="Buka menu"><i data-lucide="panel-left"></i></button>
    <span class="mr-2 h-4 w-px bg-border"></span>
    <nav aria-label="breadcrumb" class="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      <span class="hidden md:block">Aplikasi</span><i data-lucide="chevron-right" class="hidden size-3.5 md:block"></i>
      <span class="truncate font-normal text-foreground">${page.dataset.title || current?.label || ''}</span>
    </nav>
    <div class="ml-auto flex items-center gap-2">
      ${groups.flatMap((g) => g.items).filter((i) => i.count).map((i) => `<a class="btn btn-ghost btn-sm" href="${i.href}" aria-label="${i.label}" title="${i.label}"><i data-lucide="${i.icon}"></i><span data-count="${i.id}" class="tabular-nums">${i.count()}</span></a>`).join('')}
      <a class="btn btn-ghost btn-sm max-sm:hidden" href="situs-beranda.html"><i data-lucide="arrow-left"></i>Ke situs</a>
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
  const pageRoles = page.dataset.roles?.split(/\s+/)
  if (pageRoles && !pageRoles.includes(role.id)) {
    page.innerHTML = `<div class="mx-auto max-w-md space-y-3 py-16 text-center"><i data-lucide="shield-x" class="mx-auto size-10 text-muted-foreground"></i>
      <h1 class="text-xl font-semibold">Tidak punya akses</h1><p class="text-sm text-muted-foreground">Halaman ini bukan untuk ${role.label}. Server menjawab seperti halaman yang tidak ada.</p></div>`
  } else window.render?.()
  P.icons()
})

/** Shared bits for pages. */
window.UI = {
  /** Draws the top bar's numbers again after an action. */
  counts() { for (const i of PROTO.nav.flatMap((g) => g.items)) { const el = document.querySelector(`[data-count="${i.id}"]`); if (el) el.textContent = i.count() } },
  /** The prototype bar's content: who looks, the page list, and the reset. */
  viewer: () => `<label class="flex items-center gap-2"><span class="font-medium text-foreground">Prototipe</span> lihat sebagai
      <select class="h-7 rounded-md border bg-background px-1.5 text-xs text-foreground" onchange="S.role = this.value; location.reload()">${PROTO.roles.map((r) => `<option value="${r.id}" ${r.id === S.role ? 'selected' : ''}>${r.label}</option>`).join('')}</select></label>
      <span class="ml-auto flex gap-3"><a href="index.html" class="underline underline-offset-2">Daftar halaman</a><button onclick="S.reset()" class="underline underline-offset-2">Reset data</button></span>`,
  esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
  date: (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-',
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
