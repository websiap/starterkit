// /coba?jenis=&kode=|q=: the "Coba" forms of /dokumentasi are plain GET forms, which cannot put a value into a path;
// this sends the browser to the API URL the form describes, after checking the value's shape.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { PublicLayout } from '@/public/layout'
import { CODE, POSTAL_CODE } from '../../contract'

const PATHS: Record<string, { shape: RegExp; label: string; url: (code: string) => string }> = {
  regions: { shape: CODE, label: 'kode wilayah', url: code => `/api/v1/regions/${code}` },
  'postal-codes': { shape: POSTAL_CODE, label: 'kode pos (5 angka)', url: code => `/api/v1/postal-codes/${code}` },
  regencies: { shape: /^\d{2}$/, label: 'kode provinsi (contoh: 35)', url: code => `/api/v1/regencies/${code}.json` },
  districts: { shape: /^\d{2}\.\d{2}$/, label: 'kode kabupaten/kota (contoh: 35.78)', url: code => `/api/v1/districts/${code}.json` },
  villages: { shape: /^\d{2}\.\d{2}\.\d{2}$/, label: 'kode kecamatan (contoh: 35.78.01)', url: code => `/api/v1/villages/${code}.json` },
  'export-villages': { shape: /^\d{2}$/, label: 'kode provinsi (contoh: 35)', url: code => `/api/v1/export/villages/${code}.json` },
}

export function GET(c: Context<Env>) {
  const refuse = (message: string) => {
    c.status(400)
    return c.render(<PublicLayout><main class="page"><h1>Coba API</h1><p class="notice" role="alert">{message}</p>
      <p><a href="/dokumentasi">Kembali ke dokumentasi</a></p></main></PublicLayout>)
  }
  const jenis = c.req.query('jenis') ?? ''
  if (jenis === 'search') {
    const params = new URLSearchParams()
    for (const name of ['q', 'level', 'limit']) {
      const value = c.req.query(name)
      if (value) params.set(name, value)
    }
    return c.redirect(`/api/v1/search?${params}`, 302)
  }
  const target = PATHS[jenis]
  if (!target) return refuse('Jenis permintaan tidak dikenal.')
  const code = (c.req.query('kode') ?? '').trim()
  if (!target.shape.test(code)) return refuse(`Kode tidak valid: masukkan ${target.label}.`)
  return c.redirect(target.url(code), 302)
}
