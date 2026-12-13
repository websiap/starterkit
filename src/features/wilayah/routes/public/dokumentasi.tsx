// /dokumentasi: every file and endpoint of the API, with examples read from the deployed files (docs/wilayah/SPEC.md).
import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import type { Env } from '@/server/types'
import { PublicLayout } from '@/public/layout'
import { parseSearchQuery, type SearchQuery } from '../../contract'
import { readerOf } from '../../files'
import { postalLookup, regionDetail, search } from '../../lookup'
import { TOOLS } from '../../mcp'
import { exampleJson, NoData, siteOf } from '../../public/parts'

type Endpoint = {
  id: string
  title: string
  path: string
  example: string
  about: Child
  response: unknown
  /** The "Coba" form: `jenis` for /coba, and the field asked for (none: a plain link). */
  form?: { jenis: string; name: 'kode' | 'q'; label: string; value: string; pattern?: string }
}

export async function GET(c: Context<Env>) {
  const { origin, base, version } = await siteOf(c)
  if (!version) return c.render(<PublicLayout><main class="page"><h1>Dokumentasi API</h1><NoData /></main></PublicLayout>)
  const read = readerOf(c.env, origin)
  const [provinces, regencies, districts, villages, exported, exportedVillages, stats, changes, found, detail, postal] = await Promise.all([
    read('provinces.json'), read('regencies/35.json'), read('districts/35.78.json'), read('villages/35.78.01.json'),
    read('export/districts.json'), read('export/villages/35.json'), read('stats.json'), read('changes.json'),
    search(read, parseSearchQuery(new URLSearchParams({ q: 'karang pilang', limit: '2' })) as SearchQuery),
    regionDetail(read, '35.78.01'), postalLookup(read, '60221'),
  ])

  const files: Endpoint[] = [
    { id: 'version', title: 'Versi data', path: '/version.json', example: '/version.json', response: version,
      about: <>Versi data, sumber, jumlah per tingkat, dan atribusi. <code>version</code> berubah setiap kali datanya berubah.</> },
    { id: 'provinces', title: 'Daftar provinsi', path: '/provinces.json', example: '/provinces.json', response: provinces,
      about: <>Semua provinsi.</> },
    { id: 'regencies', title: 'Kabupaten/kota dalam provinsi', path: '/regencies/{kode_provinsi}.json', example: '/regencies/35.json', response: regencies,
      about: <>Kabupaten dan kota dalam satu provinsi.</>,
      form: { jenis: 'regencies', name: 'kode', label: 'Kode provinsi', value: '35', pattern: '\\d{2}' } },
    { id: 'districts', title: 'Kecamatan dalam kabupaten/kota', path: '/districts/{kode_kabupaten_kota}.json', example: '/districts/35.78.json', response: districts,
      about: <>Kecamatan dalam satu kabupaten/kota, masing-masing dengan <code>postal_codes</code> (kode pos semua desanya).</>,
      form: { jenis: 'districts', name: 'kode', label: 'Kode kabupaten/kota', value: '35.78', pattern: '\\d{2}\\.\\d{2}' } },
    { id: 'villages', title: 'Desa/kelurahan dalam kecamatan', path: '/villages/{kode_kecamatan}.json', example: '/villages/35.78.01.json', response: villages,
      about: <>Desa dan kelurahan dalam satu kecamatan, masing-masing dengan <code>postal_code</code>.</>,
      form: { jenis: 'villages', name: 'kode', label: 'Kode kecamatan', value: '35.78.01', pattern: '\\d{2}\\.\\d{2}\\.\\d{2}' } },
    { id: 'export', title: 'Ekspor untuk sinkronisasi', path: '/export/districts.json', example: '/export/districts.json', response: exported,
      about: <>Semua provinsi, kabupaten/kota, dan kecamatan beserta kode posnya dalam satu file (sekitar 300 KB, 90 KB
        terkompresi). Baris berupa array; induk sebuah kode adalah kode itu tanpa segmen terakhirnya. Kirim
        {' '}<code>If-None-Match</code> dengan ETag terakhir: jawaban <code>304</code> berarti data tidak berubah.</> },
    { id: 'export-villages', title: 'Ekspor desa/kelurahan per provinsi', path: '/export/villages/{kode_provinsi}.json', example: '/export/villages/35.json', response: exportedVillages,
      about: <>Semua desa/kelurahan dalam satu provinsi beserta kode posnya, baris <code>[kode, nama, kode_pos]</code>{' '}
        (rata-rata 85 KB; yang terbesar, Jawa Tengah, 320 KB atau 66 KB terkompresi). Kecamatan dan tingkat di atasnya ada di ekspor
        sebelumnya; induk desa adalah kodenya tanpa segmen terakhir. ETag dan <code>304</code> berlaku sama.</>,
      form: { jenis: 'export-villages', name: 'kode', label: 'Kode provinsi', value: '35', pattern: '\\d{2}' } },
    { id: 'stats', title: 'Luas dan jumlah penduduk', path: '/stats.json', example: '/stats.json', response: stats,
      about: <>Luas (km²) dan jumlah penduduk setiap provinsi dan kabupaten/kota dalam satu file (sekitar 35 KB), baris
        {' '}<code>[kode, nama, luas_km2, pria, wanita, total]</code>, ditambah total Indonesia di <code>indonesia</code>.
        Luas dari Badan Informasi Geospasial, penduduk dari Kepmendagri (lihat <code>sources</code>). Kecamatan dan
        desa/kelurahan tidak punya angka ini. Angka yang sama ada di detail <code>/regions/{'{kode}'}</code>.</> },
    { id: 'changes', title: 'Perubahan data', path: '/changes.json', example: '/changes.json', response: changes,
      about: <>Setiap versi data, terbaru dulu, dengan jumlah wilayah yang ditambah, dihapus, berganti nama, atau berganti
        kode pos, serta provinsi dan kabupaten/kota yang luas atau penduduknya berubah (<code>stats</code>), dibanding versi
        {' '}<code>previous</code>. Daftar lengkapnya per versi ada di
        {' '}<code>/changes/{'{versi}'}.json</code> (<code>added</code>, <code>removed</code>, dan <code>stats</code> berisi
        {' '}<code>[kode, nama]</code>; <code>renamed</code> dan <code>postal</code> berisi <code>[kode, lama, baru]</code>).
        Juga sebagai halaman: <a href="/perubahan">Perubahan data</a>.</> },
  ]
  const endpoints: Endpoint[] = [
    { id: 'search', title: 'Cari wilayah', path: '/search?q={kata}&level={tingkat}&limit={jumlah}', example: '/search?q=karang+pilang', response: found,
      about: <>Mencari nama di semua tingkat. Setiap kata harus menjadi awal sebuah kata di nama wilayah atau induknya
        (<code>pilang surabaya</code> menemukan Karang Pilang di Kota Surabaya), minimal 3 huruf. <code>level</code>:
        {' '}<code>province</code>, <code>regency</code>, <code>district</code>, <code>village</code>, boleh beberapa dipisah
        koma. <code>limit</code>: 1–50, bawaan 10. Hasil yang namanya memuat semua kata didahulukan, lalu tingkat yang
        lebih tinggi. Bila tidak ada yang cocok, kata yang salah ketik (minimal 4 huruf, huruf pertama benar, satu huruf
        salah, atau dua untuk kata 7 huruf ke atas) dan ejaan lama (<code>oe</code>, <code>dj</code>, <code>tj</code>)
        dibetulkan lalu dicari ulang; jawabannya membawa <code>corrected</code>, kata kunci yang dipakai
        (<code>surabya</code> → <code>"corrected": "surabaya"</code>).</>,
      form: { jenis: 'search', name: 'q', label: 'Kata kunci', value: 'karang pilang' } },
    { id: 'regions', title: 'Detail satu kode', path: '/regions/{kode}', example: '/regions/35.78.01', response: detail,
      about: <>Nama, tingkat, induk, jalur lengkap, dan <code>postal_codes</code> (untuk kecamatan dan desa) dari kode di
        tingkat mana pun. Provinsi dan kabupaten/kota juga membawa <code>area_km2</code> dan <code>population</code>
        {' '}(<code>male</code>, <code>female</code>, <code>total</code>).</>,
      form: { jenis: 'regions', name: 'kode', label: 'Kode wilayah', value: '35.78.01', pattern: '\\d{2}(\\.\\d{2}(\\.\\d{2}(\\.\\d{4})?)?)?' } },
    { id: 'postal-codes', title: 'Wilayah dari kode pos', path: '/postal-codes/{kode_pos}', example: '/postal-codes/60221', response: postal,
      about: <>Desa/kelurahan yang memakai sebuah kode pos, dikelompokkan per kecamatan.</>,
      form: { jenis: 'postal-codes', name: 'kode', label: 'Kode pos', value: '60221', pattern: '\\d{5}' } },
  ]

  const section = (endpoint: Endpoint) => <section id={endpoint.id} class="endpoint">
    <h3>{endpoint.title}</h3>
    <p class="method"><span>GET</span> <code>/api/v1{endpoint.path}</code></p>
    <p>{endpoint.about}</p>
    <pre class="code"><code>{`curl ${base}${endpoint.example}\n\nfetch('${base}${endpoint.example}').then(r => r.json())`}</code></pre>
    {endpoint.form
      ? <form class="try" action="/coba" method="get" target="_blank">
        <input type="hidden" name="jenis" value={endpoint.form.jenis} />
        <label>{endpoint.form.label} <input name={endpoint.form.name} value={endpoint.form.value} required pattern={endpoint.form.pattern} /></label>
        <button class="button" type="submit">Coba</button>
      </form>
      : <p><a class="button" href={`/api/v1${endpoint.example}`} target="_blank" rel="noreferrer">Coba</a></p>}
    <details><summary>Contoh respons{Array.isArray((endpoint.response as { data?: unknown })?.data) || endpoint.id === 'export' ? ' (daftar dipotong)' : ''}</summary>
      <pre class="code"><code>{exampleJson(endpoint.response)}</code></pre>
    </details>
  </section>

  return c.render(
    <PublicLayout>
      <main class="page docs">
        <h1>Dokumentasi API</h1>
        <p>Alamat dasar: <code>{base}</code>. Semua permintaan memakai <code>GET</code>, tanpa akun atau kunci API, dan boleh
          dipanggil dari domain mana pun (CORS <code>*</code>). Data: {version.source}, versi <code>{version.version}</code>.</p>
        <p id="openapi">Spesifikasi OpenAPI 3.1: <a href="/api/v1/openapi.json"><code>{base}/openapi.json</code></a>. Impor ke
          Postman, Insomnia, atau Bruno, atau buat klien dan tipe datanya dengan generator OpenAPI (misalnya
          {' '}<code>{`npx openapi-typescript ${base}/openapi.json -o wilayah.d.ts`}</code>).</p>
        <nav class="toc" aria-label="Daftar isi"><ul>
          {[...files, ...endpoints].map(endpoint => <li><a href={`#${endpoint.id}`}>{endpoint.title}</a></li>)}
          <li><a href="#mcp">MCP untuk aplikasi AI</a></li>
          <li><a href="#aturan">Cache, batas, dan galat</a></li>
          <li><a href="#wilayah-id">Kompatibel dengan wilayah.id</a></li>
        </ul></nav>

        <h2>Kode wilayah</h2>
        <p>Tingkat terbaca dari bentuk kodenya: <code>35</code> provinsi, <code>35.78</code> kabupaten/kota,
          {' '}<code>35.78.01</code> kecamatan, <code>35.78.01.1001</code> desa/kelurahan. Nama ditulis seperti di sumbernya
          (<code>Kabupaten Aceh Selatan</code>, <code>Kota Surabaya</code>).</p>

        <h2>Daftar per tingkat (file statis)</h2>
        <p>File JSON biasa. Setiap daftar berisi <code>data</code> (<code>code</code>, <code>name</code>, dan kode pos
          untuk kecamatan dan desa) dan <code>meta</code> (<code>version</code> dan <code>parents</code>, induk-induk dari
          daftar itu).</p>
        {files.map(section)}

        <h2>Pencarian dan pencocokan</h2>
        <p>Tiga endpoint ini dihitung di server dari file yang sama.</p>
        {endpoints.map(section)}

        <h2 id="mcp">MCP untuk aplikasi AI</h2>
        <p>Aplikasi AI yang mendukung MCP (Model Context Protocol) lewat HTTP bisa memakai data ini langsung, tanpa akun.
          Alamat server MCP: <code>{base}/mcp</code>. Semua tool hanya membaca.</p>
        <ul>
          {TOOLS.map(tool => <li><code>{tool.name}</code>: {tool.description}</li>)}
        </ul>
        <p>Claude Code:</p>
        <pre class="code"><code>{`claude mcp add --transport http wilayah ${base}/mcp`}</code></pre>
        <p>Claude di web atau desktop: tambahkan konektor kustom dengan alamat di atas. Aplikasi lain: daftarkan sebagai
          server MCP "Streamable HTTP" tanpa autentikasi. Batas permintaannya sama dengan endpoint di atas.</p>

        <h2 id="aturan">Cache, batas, dan galat</h2>
        <ul>
          <li>Setiap jawaban membawa <code>ETag</code>; kirim kembali di <code>If-None-Match</code> untuk mendapat
            {' '}<code>304</code> tanpa isi bila tidak berubah. <code>Cache-Control</code>: satu jam.</li>
          <li>File statis tidak dibatasi. Pencarian, detail, kode pos, dan MCP dibatasi 120 permintaan per menit per alamat IP;
            lebih dari itu dijawab <code>429</code> dengan <code>Retry-After</code>.</li>
          <li>Galat berupa <code>{'{ "error": "…" }'}</code>: <code>400</code> untuk kode atau parameter yang salah bentuk,
            {' '}<code>404</code> untuk kode yang tidak ada, <code>503</code> bila data belum tersedia.</li>
          <li>Path di bawah <code>/api/v1/_index/</code> adalah indeks internal untuk pencarian; bentuknya bisa berubah
            tanpa pemberitahuan. Jangan dipakai langsung.</li>
        </ul>

        <h2 id="wilayah-id">Kompatibel dengan wilayah.id</h2>
        <p>Daftar per tingkat memakai path dan bentuk yang sama dengan wilayah.id (<code>provinces.json</code>,
          {' '}<code>regencies/{'{kode}'}.json</code>, <code>districts/{'{kode}'}.json</code>, <code>villages/{'{kode}'}.json</code>,
          dengan <code>data[].code</code> dan <code>data[].name</code>). Klien wilayah.id cukup mengganti alamat dasarnya
          menjadi <code>{base}</code>.</p>

        <h2>Sumber data</h2>
        <p>{version.attribution} Teks lisensi lengkap ada di <a href="/atribusi">Atribusi</a>.</p>
      </main>
    </PublicLayout>
  )
}
