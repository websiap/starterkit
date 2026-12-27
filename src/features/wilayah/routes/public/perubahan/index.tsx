// /perubahan: every published data version, newest first, with what changed (docs/wilayah/SPEC.md, "Data changelog").
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { PublicLayout } from '@/public/layout'
import type { ChangeSummary } from '../../../changes'
import { readJson } from '../../../files'
import { NoData, changeCounts, firstStats, siteOf } from '../../../public/parts'

export async function GET(c: Context<Env>) {
  const { origin, version } = await siteOf(c)
  const changes = version && await readJson<{ data: ChangeSummary[] }>(c.env, origin, 'changes.json')
  return c.render(
    <PublicLayout>
      <main class="page">
        <h1>Perubahan data</h1>
        {changes ? <>
          <p>Data berasal dari repositori Cahya DSN dan ikut versi aplikasi situs ini: datanya hanya berubah kalau
            aplikasinya diperbarui ke versi yang membawa data baru. Di sini tercatat apa yang berubah di setiap versi data
            dibanding versi sebelumnya. Daftar yang sama tersedia sebagai <code>/api/v1/changes.json</code>.</p>
          <ul class="results changes">
            {changes.data.map(entry =>
              <li><a href={`/perubahan/${entry.version}`}>
                <span class="level">{entry.source_edited.wilayah?.slice(0, 10) ?? '–'}{entry.version === version.version ? ', versi saat ini' : ''}</span>
                <span class="name">{changeCounts(entry, firstStats(entry.changes.stats, changes.data.find(({ version }) => version === entry.previous)?.changes))}</span>
                <code>{entry.version}</code>
              </a></li>)}
          </ul>
        </> : <NoData />}
      </main>
    </PublicLayout>
  )
}
