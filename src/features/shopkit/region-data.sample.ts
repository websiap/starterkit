// A small copy of the wilayah export for tests, and a stand-in for the wilayah app.
import { vi } from 'vitest'

const BASE = 'https://wilayah.websiap.my.id'
export const SAMPLE = {
  version: '20260213-2cd4808e',
  source: 'Kepmendagri No 300.2.2-2138 Tahun 2025',
  attribution: 'Data: cahyadsn/wilayah © 2017-2025 Cahya DSN dan cahyadsn/wilayah_kodepos © 2024 Cahya DSN, lisensi MIT.',
  provinces: [['35', 'Jawa Timur'], ['11', 'Aceh']],
  regencies: [['35.78', 'Kota Surabaya'], ['35.07', 'Kabupaten Malang'], ['11.01', 'Kabupaten Aceh Selatan']],
  districts: [
    ['35.78.01', 'Karang Pilang', ['60221', '60222', '60223']],
    ['35.07.23', 'Pakis', ['65154']],
    ['11.01.01', 'Bakongan', ['23773']],
  ],
}

/** The wilayah app as the test wants it; records what was asked. */
export function upstream(data: unknown = SAMPLE, { version = SAMPLE.version, status = 200, etag = 'W/"e1"' } = {}) {
  const asked: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    asked.push(url)
    if (status !== 200) return new Response('down', { status })
    if (url === `${BASE}/api/v1/version.json`) return Response.json({ version })
    if (url === `${BASE}/api/v1/export/districts.json`) {
      const sent = new Headers(init?.headers).get('If-None-Match')
      if (sent === etag) return new Response(null, { status: 304 })
      return Response.json(data, { headers: { ETag: etag } })
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  return asked
}
