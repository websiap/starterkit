// /atribusi: the data sources and their MIT notices (docs/wilayah/SPEC.md, "Attribution").
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { PublicLayout } from '@/public/layout'
import { readJson, readText } from '../../files'
import { NoData, siteOf } from '../../public/parts'

const repositoryLink = (pinned: string) => {
  const [repository, commit] = pinned.split('@')
  return <a href={`https://github.com/${repository}/tree/${commit}`}>{repository}</a>
}

export async function GET(c: Context<Env>) {
  const { origin, version } = await siteOf(c)
  const [notice, stats] = version
    ? await Promise.all([readText(c.env, origin, 'LICENSE-DATA.txt'), readJson<{ sources: { area: string; population: string } }>(c.env, origin, 'stats.json')])
    : [null, null]
  return c.render(
    <PublicLayout>
      <main class="page">
        <h1>Atribusi data</h1>
        {version && notice ? <>
          <p>Data wilayah administrasi dan kode pos di situs ini dibuat dari dua repositori milik Cahya DSN, keduanya
            berlisensi MIT, mengikuti {version.source}:</p>
          <ul>
            <li>{repositoryLink(version.source_commits.wilayah)}: kode dan nama wilayah (diperbarui {version.source_edited.wilayah ?? '–'}).</li>
            <li>{repositoryLink(version.source_commits.wilayah_kodepos)}: kode pos per desa/kelurahan (diperbarui {version.source_edited.wilayah_kodepos ?? '–'}).</li>
          </ul>
          {stats && <p>Luas dan jumlah penduduk setiap provinsi dan kabupaten/kota juga dari {repositoryLink(version.source_commits.wilayah)}.
            Luas: {stats.sources.area}. Penduduk: {stats.sources.population}.</p>}
          <p>Versi data <code>{version.version}</code>. Teks yang sama tersedia sebagai <a href="/atribusi.txt">atribusi.txt</a>{' '}
            dan di <code>/api/v1/LICENSE-DATA.txt</code>.</p>
          <pre class="code license">{notice}</pre>
        </> : <NoData />}
      </main>
    </PublicLayout>
  )
}
