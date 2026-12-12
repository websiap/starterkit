// /cari?q=: the search of the API as a page, for people (docs/wilayah/SPEC.md, "Pages").
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { PublicLayout } from '@/public/layout'
import { parseSearchQuery } from '../../contract'
import { readerOf } from '../../files'
import { overLimit } from '../../http'
import { NoData as NoDataError, search } from '../../lookup'
import { LEVEL_LABEL, NoData, SearchForm } from '../../public/parts'

type Hit = Awaited<ReturnType<typeof search>>['data'][number]

export async function GET(c: Context<Env>) {
  const raw = c.req.query('q') ?? ''
  const page = (status: 200 | 400 | 429 | 503, body: unknown) => {
    c.status(status)
    return c.render(
      <PublicLayout>
        <main class="page">
          <h1>Cari wilayah</h1>
          <SearchForm query={raw} compact />
          {body}
        </main>
      </PublicLayout>
    )
  }
  if (!raw) return page(200, <p class="muted">Ketik nama provinsi, kabupaten/kota, kecamatan, atau desa/kelurahan, minimal 3 huruf.</p>)
  const query = parseSearchQuery(new URLSearchParams({ q: raw, limit: '50' }))
  if ('error' in query) return page(400, <p class="notice" role="alert">{query.error}</p>)
  if (await overLimit(c)) return page(429, <p class="notice" role="alert">Terlalu banyak permintaan. Coba lagi sebentar.</p>)
  let hits: Hit[]
  let corrected: string | undefined
  try {
    ({ data: hits, corrected } = await search(readerOf(c.env, new URL(c.req.url).origin), query))
  } catch (error) {
    if (error instanceof NoDataError) return page(503, <NoData />)
    throw error
  }
  if (!hits.length) return page(200, <p class="muted">Tidak ada wilayah yang cocok dengan «{query.text}».</p>)
  return page(200, <>
    {corrected
      ? <p class="muted">Tidak ada yang cocok dengan «{query.text}». Menampilkan hasil untuk «{corrected}» ({hits.length === 50 ? '50 hasil teratas' : `${hits.length} hasil`}).</p>
      : <p class="muted">{hits.length === 50 ? '50 hasil teratas' : `${hits.length} hasil`} untuk «{query.text}».</p>}
    <ol class="results">
      {hits.map(hit => <li>
        <a href={`/api/v1/regions/${hit.code}`}>
          <span class="level">{LEVEL_LABEL[hit.level]}</span>
          <span class="name">{hit.path}</span>
          <code>{hit.code}</code>
        </a>
      </li>)}
    </ol>
  </>)
}
