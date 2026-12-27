// /perubahan/{version}: the regions one data version added, removed, renamed, or gave another postal code, area, or
// population (docs/wilayah/SPEC.md, "Data changelog").
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { PublicLayout } from '@/public/layout'
import { VERSION, summaryOf, type ChangeEntry } from '../../../changes'
import { ancestorsOf, levelOf } from '../../../contract'
import { readJson } from '../../../files'
import { LEVEL_LABEL, changeCounts, firstStats, siteOf } from '../../../public/parts'

/** Rows shown per list; the JSON file has them all. */
const SHOWN = 300

export async function GET(c: Context<Env>) {
  const wanted = c.req.param('version') ?? ''
  const { origin } = await siteOf(c)
  const entry = VERSION.test(wanted) ? await readJson<ChangeEntry>(c.env, origin, `changes/${wanted}.json`) : null
  if (!entry) return c.notFound()
  const newStats = firstStats(entry.stats, entry.previous ? await readJson<ChangeEntry>(c.env, origin, `changes/${entry.previous}.json`) : null)
  const names = await readJson<Record<string, string>>(c.env, origin, '_index/names.json') ?? {}
  const where = (code: string) => {
    const parents = ancestorsOf(code).reverse().map(parent => names[parent] ?? parent)
    return `${LEVEL_LABEL[levelOf(code)]}${parents.length ? `, ${parents.join(', ')}` : ''}`
  }
  const json = `/api/v1/changes/${entry.version}.json`
  // A region still there links to its JSON; a removed one has none.
  const section = (title: string, rows: string[][], cell: (row: string[]) => unknown, linked = true) => rows.length > 0 && <>
    <h2>{title} ({rows.length})</h2>
    <ul class="results">
      {rows.slice(0, SHOWN).map(row => {
        const inner = <><span class="level">{where(row[0]!)}</span><span class="name">{cell(row)}</span><code>{row[0]}</code></>
        return <li>{linked ? <a href={`/api/v1/regions/${row[0]}`}>{inner}</a> : <span class="row">{inner}</span>}</li>
      })}
    </ul>
    {rows.length > SHOWN && <p class="muted">Dan {rows.length - SHOWN} lainnya, lengkap di <a href={json}>{json}</a>.</p>}
  </>
  return c.render(
    <PublicLayout>
      <main class="page">
        <p><a href="/perubahan">← Semua versi</a></p>
        <h1>Versi data <code>{entry.version}</code></h1>
        <p>Sumber diperbarui {entry.source_edited.wilayah ?? '–'} (wilayah) dan {entry.source_edited.wilayah_kodepos ?? '–'}{' '}
          (kode pos). {entry.previous
            ? <>Dibanding versi <a href={`/perubahan/${entry.previous}`}><code>{entry.previous}</code></a>: {changeCounts(summaryOf(entry), newStats)}</>
            : 'Versi pertama yang diterbitkan di situs ini.'}</p>
        {section('Wilayah baru', entry.added, ([, name]) => name)}
        {section('Wilayah dihapus', entry.removed, ([, name]) => name, false)}
        {section('Berganti nama', entry.renamed, ([, before, after]) => <>{before} → <strong>{after}</strong></>)}
        {section('Berganti kode pos', entry.postal, ([, before, after]) => <>{before} → <strong>{after}</strong></>)}
        {section(newStats ? 'Kini punya data luas dan penduduk' : 'Berganti luas atau penduduk', entry.stats ?? [], ([, name]) => name)}
        <p class="source">Data lengkap versi ini: <a href={json}>{json}</a>.</p>
      </main>
    </PublicLayout>
  )
}
