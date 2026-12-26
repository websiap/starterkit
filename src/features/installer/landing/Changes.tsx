import type { Offer, ReleaseChange } from '../contract'
import { appHref, installHref, type Site } from './ui'

// What changed in each version of an app (docs/installer/website/SPEC.md §3.9). `changes` holds nothing newer than the
// offered version (releases.ts).

const DAY = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' })

export const VersionTitle = ({ change: { version, date } }: { change: ReleaseChange }) =>
  <>Versi {version}{date && <time class="versi-tanggal" datetime={date}>{DAY.format(new Date(date))}</time>}</>

/** The plain text of an admin or a release: a line that starts with "- " is a list item, any other a paragraph. */
export function Notes({ text, lines = Infinity }: { text: string; lines?: number }) {
  const rows = text.split('\n').map(line => line.trim()).filter(Boolean)
  const blocks: { list: boolean; rows: string[] }[] = []
  for (const row of rows.slice(0, lines)) {
    const list = row.startsWith('- ')
    const last = blocks.at(-1)
    if (list && last?.list) last.rows.push(row.slice(2))
    else blocks.push({ list, rows: [list ? row.slice(2) : row] })
  }
  return <div class="isi-catatan">{blocks.map(block => block.list ? <ul>{block.rows.map(row => <li>{row}</li>)}</ul> : <p>{block.rows[0]}</p>)}</div>
}

export function Changes({ site, offer: { usecase, title, version }, changes }: { site: Site; offer: Offer; changes: ReleaseChange[] }) {
  const silent = changes.filter(change => !change.notes)
  return <>
    <nav class="jejak" aria-label="Lokasi halaman"><a href="/aplikasi">Aplikasi</a> / <a href={appHref(usecase)}>{title}</a> / Yang baru</nav>
    <header class="judul judul-daftar">
      <h1>Yang baru di {title}</h1>
      <p class="lede">Versi yang bisa dipasang sekarang: {version}.{changes.some(change => change.notes && change.date) && ' Tanggalnya adalah hari versi itu tersedia di WebSIAP.'}</p>
    </header>
    <section class="section daftar" aria-label="Perubahan tiap versi">
      <ol class="perubahan">{changes.map(change => change.notes && <li class="versi"><h2><VersionTitle change={change} /></h2><Notes text={change.notes} /></li>)}</ol>
      {silent.length > 0 && <p class="kecil">Belum ada catatan untuk versi: {silent.map(change => change.version).join(', ')}.</p>}
      <p class="kecil">Sudah memakai {title}? Buka <a href="/app">Aplikasi saya</a> untuk memperbarui. Aplikasi Anda tidak berubah sebelum Anda menekan Perbarui.</p>
      <p class="actions"><a class="button" href={installHref(usecase, site.signedIn)}>Pasang {title}</a><a class="button button-quiet" href={appHref(usecase)}>Tentang {title}</a></p>
    </section>
  </>
}
