// /perubahan: every published data version, newest first, with what changed (docs/wilayah/SPEC.md, "Data changelog").
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { PublicLayout } from '@/public/layout'
import type { ChangeSummary } from '../../../changes'
import { readJson } from '../../../files'
import { NoData, changeCounts, siteOf } from '../../../public/parts'

export async function GET(c: Context<Env>) {
  const { origin, version } = await siteOf(c)
  const changes = version && await readJson<{ data: ChangeSummary[] }>(c.env, origin, 'changes.json')
  return c.render(
    <PublicLayout>
      <main class="page">
        <h1>Perubahan data</h1>
        {changes ? <>
          <p>Data mengikuti repositori Cahya DSN. Setiap kali sumbernya berubah, situs ini menerbitkan versi data baru
            dan mencatat wilayah yang ditambah, dihapus, berganti nama, atau berganti kode pos dibanding versi
            sebelumnya. Daftar yang sama tersedia sebagai <code>/api/v1/changes.json</code>.</p>
          <ul class="results changes">
            {changes.data.map(entry =>
              <li><a href={`/perubahan/${entry.version}`}>
                <span class="level">{entry.source_edited.wilayah?.slice(0, 10) ?? '–'}{entry.version === version.version ? ', versi saat ini' : ''}</span>
                <span class="name">{changeCounts(entry)}</span>
                <code>{entry.version}</code>
              </a></li>)}
          </ul>
        </> : <NoData />}
      </main>
    </PublicLayout>
  )
}
