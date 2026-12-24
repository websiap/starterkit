// Prototype theme: the starter's Tailwind v4 theme (src/ui/style.css) for the Tailwind browser CDN, plus the shadcn
// component recipes of src/ui/components as small classes. Each page loads, in <head> and in this order:
//   <script src="assets/theme.js"></script>
//   <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.3"></script>
//   <script src="https://cdn.jsdelivr.net/npm/lucide@1.70.0/dist/umd/lucide.min.js"></script>
//   <script src="assets/data.js"></script>
//   <script src="assets/shell.js"></script>   (app pages only, not index.html)
// Prototypes only: no build, no React. The colour tokens and the pinned versions follow src/ui/style.css and
// package.json (tests/templates.test.ts) in the starter's template; a project's copy is its own: add its recipes at
// the end of THEME.

const THEME = String.raw`
@custom-variant dark (&:is(.dark *));
@theme inline {
  --font-sans: 'DM Sans', sans-serif;
  --color-background: var(--background); --color-foreground: var(--foreground);
  --color-card: var(--card); --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover); --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary); --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary); --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted); --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent); --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-success: var(--success); --color-success-foreground: var(--success-foreground);
  --color-warning: var(--warning); --color-warning-foreground: var(--warning-foreground);
  --color-border: var(--border); --color-input: var(--input); --color-ring: var(--ring);
  --radius-sm: calc(var(--radius) - 4px); --radius-md: calc(var(--radius) - 2px); --radius-lg: var(--radius); --radius-xl: calc(var(--radius) + 4px);
  --color-sidebar: var(--sidebar); --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary); --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent); --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border); --color-sidebar-ring: var(--sidebar-ring);
}
:root {
  --radius: 0.625rem;
  --background: #fafbf9; --foreground: #262c29; --card: #ffffff; --card-foreground: #262c29;
  --popover: #ffffff; --popover-foreground: #262c29; --primary: #296c4e; --primary-foreground: #ffffff;
  --secondary: #e8eee4; --secondary-foreground: #365c40; --muted: #f2f5ef; --muted-foreground: #667361;
  --accent: #e2eadf; --accent-foreground: #305e3e; --destructive: #b3382b;
  --success: #18794e; --success-foreground: #ffffff; --warning: #a35a00; --warning-foreground: #ffffff;
  --border: #e0e6dc; --input: #d4ddce; --ring: #4b8964;
  --sidebar: #f4f7f1; --sidebar-foreground: #262c29; --sidebar-primary: #296c4e; --sidebar-primary-foreground: #ffffff;
  --sidebar-accent: #e2eadf; --sidebar-accent-foreground: #305e3e; --sidebar-border: #e0e6dc; --sidebar-ring: #4b8964;
}
.dark {
  color-scheme: dark;
  --background: #121513; --foreground: #e8ede6; --card: #1a1e1b; --card-foreground: #e8ede6;
  --popover: #1a1e1b; --popover-foreground: #e8ede6; --primary: #5fb988; --primary-foreground: #0d1f16;
  --secondary: #243028; --secondary-foreground: #bcd8c4; --muted: #1f2521; --muted-foreground: #96a392;
  --accent: #26332b; --accent-foreground: #cfe6d6; --destructive: #e0685a;
  --success: #6ed3a0; --success-foreground: #0d1f16; --warning: #f2b252; --warning-foreground: #241703;
  --border: #2c352f; --input: #38433b; --ring: #5fb988;
  --sidebar: #161a17; --sidebar-foreground: #e8ede6; --sidebar-primary: #5fb988; --sidebar-primary-foreground: #0d1f16;
  --sidebar-accent: #26332b; --sidebar-accent-foreground: #cfe6d6; --sidebar-border: #2c352f; --sidebar-ring: #5fb988;
}
@layer base {
  * { @apply border-border outline-ring/50; }
  body { @apply bg-background text-foreground font-sans antialiased; }
  button:not(:disabled), [role="button"]:not([aria-disabled="true"]) { cursor: pointer; }
  a:focus-visible { @apply rounded-sm outline-2 outline-offset-4 outline-ring; }
  ::selection { background: #d6e9dc; }
  .dark ::selection { background: #2f4a3a; }
  [hidden] { display: none !important; }
}
/* src/ui/components/button.tsx */
@utility btn { @apply inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-all outline-none h-9 px-4 py-2 has-[>svg]:px-3 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4; }
@utility btn-primary { @apply bg-primary text-primary-foreground hover:bg-primary/90; }
@utility btn-outline { @apply border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground; }
@utility btn-secondary { @apply bg-secondary text-secondary-foreground hover:bg-secondary/80; }
@utility btn-ghost { @apply hover:bg-accent hover:text-accent-foreground; }
@utility btn-destructive { @apply bg-destructive text-white hover:bg-destructive/90; }
@utility btn-sm { @apply h-8 gap-1.5 px-3 has-[>svg]:px-2.5; }
@utility btn-lg { @apply h-10 px-6 has-[>svg]:px-4; }
@utility btn-icon { @apply size-9 px-0; }
/* badge.tsx */
@utility badge { @apply inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap [&>svg]:size-3; }
@utility badge-default { @apply bg-primary text-primary-foreground; }
@utility badge-secondary { @apply bg-secondary text-secondary-foreground; }
@utility badge-success { @apply bg-success/15 text-success; }
@utility badge-warning { @apply bg-warning/15 text-warning; }
@utility badge-destructive { @apply bg-destructive/12 text-destructive; }
@utility badge-outline { @apply border-border text-foreground; }
/* card.tsx, input.tsx, label.tsx, table.tsx, tabs.tsx */
@utility card { @apply flex flex-col gap-6 rounded-xl border bg-card py-6 text-card-foreground shadow-sm; }
@utility input { @apply h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs outline-none placeholder:text-muted-foreground md:text-sm focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive; }
@utility textarea { @apply min-h-16 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs outline-none placeholder:text-muted-foreground md:text-sm focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50; }
@utility label { @apply flex items-center gap-2 text-sm leading-none font-medium select-none; }
@utility tbl { @apply w-full caption-bottom text-sm [&_thead_tr]:border-b [&_tbody_tr]:border-b [&_tbody_tr:last-child]:border-0 [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-muted/50 [&_th]:h-10 [&_th]:px-2 [&_th:not(.text-right):not(.text-center)]:text-left [&_th]:align-middle [&_th]:font-medium [&_th]:whitespace-nowrap [&_td]:p-2 [&_td]:align-middle [&_td]:whitespace-nowrap; }
@utility tabs-list { @apply inline-flex h-9 w-fit items-center justify-center rounded-lg bg-muted p-[3px] text-muted-foreground; }
@utility tabs-trigger { @apply inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-2.5 py-1 text-sm font-medium whitespace-nowrap text-foreground/70 aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-sm [&_svg]:size-4; }
@utility stat { @apply space-y-2 rounded-lg border bg-card p-4; }
@utility kv { @apply flex items-center justify-between gap-3 py-1.5 text-sm [&>span:first-child]:text-muted-foreground [&>span:last-child]:text-right [&>span:last-child]:whitespace-nowrap; }
/* Printing a page (a report, a receipt): the content only, without the sidebar, the top bar, and the prototype bar. */
@media print { .no-print { display: none !important; } body { background: #fff; } }
@utility proto-note { @apply rounded-lg border border-dashed border-primary/40 bg-primary/5 px-3 py-2 text-xs text-muted-foreground; }
/* Project recipes below. */
@utility tulisan { @apply space-y-3 text-[0.95rem] leading-relaxed break-words [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[0.85em] [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:bg-muted [&_pre]:p-3 [&_pre]:text-sm [&_pre_code]:bg-transparent [&_pre_code]:p-0; }
@utility tag { @apply inline-flex items-center rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground; }
@utility aksi { @apply inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-3.5; }
@utility kosong { @apply rounded-xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground; }
`

document.write('<link rel="preconnect" href="https://fonts.googleapis.com">')
document.write('<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;450;500;550;600;650;700&display=swap" rel="stylesheet">')
document.write('<style type="text/tailwindcss">' + THEME + '</style>')

/** Small helpers shared by the prototypes. */
window.P = {
  /** Rupiah, as the app shows it (IDR exponent 0). */
  rp: (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID'),
  /** Digits of a typed amount. */
  digits: (s) => { const d = String(s).replace(/[^\d]/g, ''); return d ? parseInt(d, 10) : 0 },
  /** Replaces <i data-lucide="..."> placeholders with icons; call again after rendering new markup. */
  icons: () => window.lucide && window.lucide.createIcons({ attrs: { 'stroke-width': 2 } }),
  /** A toast like sonner's, bottom right. */
  toast(message, kind = 'success') {
    let box = document.getElementById('toasts')
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.className = 'fixed right-4 bottom-4 z-[70] flex flex-col gap-2'; document.body.append(box) }
    const item = document.createElement('div')
    item.className = 'flex items-center gap-2 rounded-lg border bg-popover px-4 py-3 text-sm shadow-lg'
    item.innerHTML = `<i data-lucide="${kind === 'error' ? 'circle-alert' : 'circle-check'}" class="size-4 ${kind === 'error' ? 'text-destructive' : 'text-success'}"></i><span></span>`
    item.querySelector('span').textContent = message
    box.append(item); P.icons()
    setTimeout(() => item.remove(), 3200)
  },
  /** Opens or closes an overlay (sheet or dialog) by id; Escape and the backdrop close it. */
  open(id) { const el = document.getElementById(id); el.hidden = false; document.body.style.overflow = 'hidden'; P.icons() },
  close(id) { document.getElementById(id).hidden = true; document.body.style.overflow = '' },
  /** Tabs: buttons with [data-tab] inside [data-tabs], panels with [data-panel] in the same root. */
  tabs(root = document) {
    root.querySelectorAll('[data-tabs]').forEach((list) => {
      const scope = list.closest('[data-tabs-root]') || document
      const show = (name) => {
        list.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)))
        scope.querySelectorAll(':scope [data-panel]').forEach((p) => { if (p.closest('[data-tabs-root]') === list.closest('[data-tabs-root]')) p.hidden = p.dataset.panel !== name })
      }
      list.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab) })
      show(list.querySelector('[data-tab][aria-selected="true"]')?.dataset.tab || list.querySelector('[data-tab]').dataset.tab)
    })
  },
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  document.querySelectorAll('[data-overlay]:not([hidden])').forEach((el) => P.close(el.id))
})
document.addEventListener('click', (e) => {
  const closer = e.target.closest('[data-close]')
  if (closer) P.close(closer.dataset.close || closer.closest('[data-overlay]').id)
  else if (e.target.matches('[data-overlay]')) P.close(e.target.id)
})
document.addEventListener('DOMContentLoaded', () => { P.tabs(); P.icons() })
