// The public site around <main id="situs">: prototype bar, header with search, footer, and the login dialog. The app
// pages load this file too, for the pieces both sides show (rendered Markdown, question rows, the editor).
// A page defines window.render(), which fills #situs (or #page) and is called again after each action.
const { esc } = UI

window.SITE = {
  /** The part of Markdown the app supports, without HTML or images: enough for the prototype. */
  md(source) {
    const inline = (text) => esc(text).split(/(`[^`]+`)/).map((part) => part.startsWith('`') && part.length > 2 ? `<code>${part.slice(1, -1)}</code>` : part
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/!?\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="ugc nofollow noopener">$1</a>')
      .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="ugc nofollow noopener">$2</a>')).join('')
    return String(source).split(/(```[\s\S]*?```)/).map((part) => {
      if (part.startsWith('```')) return `<pre tabindex="0"><code>${esc(part.replace(/^```.*\n?/, '').replace(/\n?```$/, ''))}</code></pre>`
      return part.split(/\n{2,}/).filter((x) => x.trim()).map((block) => {
        const lines = block.trim().split('\n')
        return lines.every((l) => /^[-*] /.test(l)) ? `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>` : `<p>${lines.map(inline).join('<br>')}</p>`
      }).join('')
    }).join('')
  },
  plain: (source, max = 150) => { const text = source.replace(/```[\s\S]*?```/g, ' ').replace(/[`*]/g, '').replace(/\s+/g, ' ').trim(); return text.length > max ? text.slice(0, max).replace(/\s\S*$/, '') + '…' : text },
  initials: (name) => name.split(' ').map((w) => w[0]).slice(0, 2).join(''),
  avatar: (user, size = 'size-7') => `<span class="flex ${size} shrink-0 items-center justify-center rounded-full bg-secondary text-[0.65rem] font-semibold text-secondary-foreground" aria-hidden="true">${user ? SITE.initials(user.name) : '?'}</span>`,
  /** A name that links to the public profile, with points while reputation is on. */
  person(id) {
    const user = id && S.user(id)
    if (!user) return '<span class="italic">Pengguna dihapus</span>'
    return `<a class="font-medium text-foreground hover:underline" href="situs-profil.html?u=${user.handle}">${esc(user.name)}</a>${S.db.settings.reputation ? ` <span title="Poin reputasi" class="tabular-nums">${S.nf(S.points(user))}</span>` : ''}`
  },
  tags: (list) => list.map((t) => `<a class="tag hover:bg-accent" href="situs-beranda.html?tag=${t}">${t}</a>`).join(''),
  url: (post) => post.kind === 'question' ? `situs-pertanyaan.html?id=${post.id}` : `situs-pertanyaan.html?id=${post.questionId}#j-${post.id}`,
  state: (post) => ({ pending: '<span class="badge badge-warning">Menunggu ditinjau</span>', rejected: '<span class="badge badge-destructive">Ditolak</span>', deleted: '<span class="badge badge-outline">Dihapus</span>' })[post.status] ?? '',

  /** One question in a list: votes and answers first, since they tell whether opening it is worth the time. */
  row(q) {
    const answers = S.published(q.id).length, solved = Boolean(q.acceptedId)
    return `<li class="flex gap-4 py-4 sm:gap-5">
      <div class="flex w-14 shrink-0 flex-col items-stretch gap-1.5 text-center text-xs text-muted-foreground sm:w-16">
        <span class="py-0.5"><b class="block text-base leading-tight font-semibold text-foreground tabular-nums">${S.score(q)}</b>suara</span>
        <span class="rounded-md border py-1 ${solved ? 'border-transparent bg-primary text-primary-foreground' : answers ? 'border-primary/40 text-primary' : 'border-dashed'}" ${solved ? 'title="Sudah ada jawaban yang diterima"' : ''}><b class="block text-base leading-tight font-semibold tabular-nums">${answers}</b>jawaban</span>
      </div>
      <div class="min-w-0 flex-1 space-y-1.5">
        <h2 class="text-base leading-snug font-semibold"><a class="hover:text-primary hover:underline" href="${SITE.url(q)}">${esc(q.title)}</a>${q.closed ? ' <span class="badge badge-outline align-middle">Ditutup</span>' : ''}</h2>
        <p class="line-clamp-2 text-sm text-muted-foreground">${esc(SITE.plain(q.body))}</p>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2 pt-0.5 text-xs text-muted-foreground"><span class="flex flex-wrap gap-1.5">${SITE.tags(q.tags)}</span><span class="sm:ml-auto">${SITE.person(q.authorId)} · ${S.ago(q.createdAt)}</span></div>
      </div></li>`
  },

  /** The Markdown editor: toolbar, text, and preview. */
  editor: (id, value = '', placeholder = '') => `<div class="overflow-hidden rounded-md border border-input shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
    <div class="flex flex-wrap items-center gap-0.5 border-b bg-muted/60 px-1.5 py-1">
      ${[['bold', 'Tebal', '**', '**'], ['code', 'Kode dalam kalimat', '`', '`'], ['square-code', 'Blok kode', '\\n```\\n', '\\n```\\n'], ['link', 'Tautan', '[', '](https://)'], ['list', 'Daftar', '\\n- ', '']].map(([icon, label, a, b]) => `<button type="button" class="aksi" aria-label="${label}" title="${label}" onclick="SITE.wrap('${id}', '${a}', '${b}')"><i data-lucide="${icon}"></i></button>`).join('')}
      <button type="button" class="aksi ml-auto" aria-pressed="false" onclick="SITE.preview('${id}', this)"><i data-lucide="eye"></i><span>Pratinjau</span></button>
    </div>
    <textarea id="${id}" rows="9" class="block w-full resize-y bg-transparent px-3 py-2 text-base outline-none placeholder:text-muted-foreground md:text-sm" placeholder="${placeholder}">${esc(value)}</textarea>
    <div id="${id}-preview" class="tulisan min-h-48 px-3 py-2" hidden></div></div>`,
  wrap(id, before, after) {
    const box = document.getElementById(id), { selectionStart: a, selectionEnd: b, value } = box
    box.setRangeText(before + value.slice(a, b) + after, a, b, 'end')
    if (a === b) box.selectionStart = box.selectionEnd = a + before.length
    box.focus()
  },
  preview(id, button) {
    const box = document.getElementById(id), view = document.getElementById(`${id}-preview`), on = view.hidden
    view.innerHTML = SITE.md(box.value) || '<p class="text-muted-foreground">Belum ada isi.</p>'
    view.hidden = !on; box.hidden = on
    button.setAttribute('aria-pressed', String(on)); button.querySelector('span').textContent = on ? 'Tulis' : 'Pratinjau'
  },
  /** What a not yet approved account reads above a form, with the place of the Turnstile check. */
  reviewNote: () => S.me() && !S.approved() ? `<div class="space-y-3"><p class="rounded-lg bg-warning/10 px-3 py-2 text-sm">Tulisan pertamamu ditinjau moderator sebelum tayang. Setelah satu disetujui, tulisan berikutnya langsung tayang.</p>${S.db.settings.turnstile ? '<p class="proto-note">Tempat kotak verifikasi Turnstile, hanya untuk akun yang belum disetujui.</p>' : ''}</div>` : '',

  /** Runs a rule, says what happened, and draws the page again. */
  run(action, message) {
    if (!S.me()) return P.open('masuk')
    try { const result = action(); if (message) P.toast(message); window.render(); UI.counts(); return result ?? true } catch (e) { P.toast(e.message, 'error'); return null }
  },
  login(role, next) { S.role = role; if (next) location.href = next; else location.reload() },
}

document.addEventListener('DOMContentLoaded', () => {
  const page = document.getElementById('situs')
  if (!page) return
  const me = S.me(), unread = S.unread(), query = new URLSearchParams(location.search).get('q') ?? ''
  page.insertAdjacentHTML('beforebegin', `<div class="no-print flex flex-wrap items-center gap-2 border-b border-dashed border-primary/40 bg-primary/5 px-4 py-1.5 text-xs text-muted-foreground">${UI.viewer()}</div>
  <header class="sticky top-0 z-20 border-b bg-background/95 backdrop-blur"><div class="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
    <a href="situs-beranda.html" class="flex items-center gap-2 font-semibold"><span class="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">U</span>UrunJawab</a>
    <form action="situs-beranda.html" role="search" class="relative order-last w-full sm:order-none sm:ml-4 sm:max-w-sm sm:flex-1"><i data-lucide="search" class="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"></i><input name="q" type="search" aria-label="Cari pertanyaan" placeholder="Cari pertanyaan" class="input pl-9" value="${esc(query)}"></form>
    <nav class="ml-auto flex items-center gap-1.5">
      <a href="situs-tag.html" class="btn btn-ghost btn-sm max-sm:hidden">Tag</a>
      ${me ? `<a href="app-notifikasi.html" class="btn btn-ghost btn-icon relative" aria-label="Notifikasi, ${unread} belum dibaca"><i data-lucide="bell"></i>${unread ? `<span class="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[0.65rem] font-semibold text-white">${unread}</span>` : ''}</a>
      <a href="app-tulisan.html" aria-label="Halaman saya" title="Halaman saya">${SITE.avatar(me, 'size-8')}</a>` : `<button class="btn btn-ghost btn-sm" onclick="P.open('masuk')">Masuk</button>`}
      <a href="situs-tanya.html" class="btn btn-primary btn-sm ml-1">Bertanya</a>
    </nav></div></header>`)
  page.classList.add('mx-auto', 'block', 'min-h-[60vh]', 'w-full', 'max-w-5xl', 'px-4', 'py-6', 'md:py-8')
  const next = page.dataset.next ?? ''
  page.insertAdjacentHTML('afterend', `<footer class="border-t"><div class="mx-auto flex max-w-5xl flex-wrap gap-x-5 gap-y-2 px-4 py-6 text-sm text-muted-foreground"><span>UrunJawab, komunitas pengembang web Indonesia</span><a class="hover:underline sm:ml-auto" href="situs-tag.html">Semua tag</a></div></footer>
  ${UI.dialog('masuk', 'Masuk ke UrunJawab', `<p class="text-sm text-muted-foreground">Masuk untuk bertanya, menjawab, dan memberi suara. Setelah itu kamu kembali ke halaman ini.</p>
    <button class="btn btn-outline w-full" onclick="SITE.login('baru', '${next}')">Lanjutkan dengan Google</button>
    <p class="proto-note">Prototipe masuk sebagai Dewi, anggota baru yang belum disetujui. <button class="underline" onclick="SITE.login('anggota', '${next}')">Masuk sebagai Budi, anggota yang sudah disetujui</button></p>`)}`)
  window.render?.()
  P.icons()
})
