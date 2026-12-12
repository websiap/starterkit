import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { PublicLayout } from '@/public/layout'
import { formatNumber, LEVEL_LABEL, NoData, SearchForm, siteOf } from '../../public/parts'

export async function GET(c: Context<Env>) {
  const { base, version } = await siteOf(c)
  return c.render(
    <PublicLayout>
      <main class="hero wilayah-home">
        <p class="eyebrow">API DATA WILAYAH INDONESIA</p>
        <h1>Kode wilayah dan kode pos Indonesia</h1>
        <p>Provinsi, kabupaten/kota, kecamatan, dan desa/kelurahan beserta kode posnya, sebagai JSON yang bisa dipanggil
          langsung dari browser atau server. Tanpa akun, tanpa kunci API, CORS terbuka.</p>
        <SearchForm />
        {version ? <>
          <ul class="stats" aria-label="Jumlah wilayah">
            {(['province', 'regency', 'district', 'village'] as const).map(level =>
              <li><strong>{formatNumber(version.counts[level])}</strong><span>{LEVEL_LABEL[level]}</span></li>)}
            <li><strong>{formatNumber(version.counts.postal_codes)}</strong><span>Kode pos</span></li>
          </ul>
          <pre class="code"><code>curl {base}/provinces.json</code></pre>
          <p class="links"><a class="button" href="/dokumentasi">Dokumentasi API</a> <a class="button secondary" href="/atribusi">Atribusi data</a></p>
          <p class="source">Sumber: {version.source}. Versi data <a href="/perubahan"><code>{version.version}</code></a>. {version.attribution}</p>
        </> : <NoData />}
      </main>
    </PublicLayout>
  )
}
