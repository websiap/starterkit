// The OpenAPI 3.1 document of the API (GET /api/v1/openapi.json, docs/wilayah/SPEC.md, "OpenAPI"). The response
// shapes are zod schemas: the document's JSON Schemas are made from them, and openapi.test.ts parses the generated
// files and the endpoints' answers with the same schemas, so the document cannot drift from what the API serves.
import * as z from 'zod'
import { CODE, LEVELS, MAX_LIMIT, MAX_QUERY, POSTAL_CODE, DEFAULT_LIMIT } from './contract'
import { VERSION } from './changes'

const registry = z.registry<{ id: string }>()
const named = <T extends z.ZodType>(id: string, description: string, schema: T): T => {
  const described = schema.meta({ description }) as T
  registry.add(described as z.ZodType, { id })
  return described
}

const text = (pattern: RegExp, description: string, example: string) =>
  z.string().regex(pattern).meta({ description, examples: [example] })

const ProvinceCode = text(/^\d{2}$/, 'Kode provinsi.', '35')
const RegencyCode = text(/^\d{2}\.\d{2}$/, 'Kode kabupaten/kota.', '35.78')
const DistrictCode = text(/^\d{2}\.\d{2}\.\d{2}$/, 'Kode kecamatan.', '35.78.01')
const VillageCode = text(/^\d{2}\.\d{2}\.\d{2}\.\d{4}$/, 'Kode desa/kelurahan.', '35.78.01.1001')
const AnyCode = text(CODE, 'Kode wilayah di tingkat mana pun.', '35.78.01')
const PostalCode = text(POSTAL_CODE, 'Kode pos.', '60221')
const DataVersion = text(VERSION, 'Versi data: tanggal sumber dan sidik jari isinya.', '20260213-2cd4808e')
const Name = z.string().meta({ description: 'Nama seperti di sumbernya.', examples: ['Karang Pilang'] })
const Count = z.number().int().nonnegative()

const Level = named('Level', 'Tingkat wilayah.', z.enum(LEVELS))
const Parent = named('Parent', 'Satu induk, provinsi dulu.', z.strictObject({ code: AnyCode, name: Name, level: Level }))
const ListMeta = named('ListMeta', 'Versi data dan induk-induk dari daftar.', z.strictObject({ version: DataVersion, parents: z.array(Parent) }))
const listOf = (item: z.ZodType) => z.strictObject({ data: z.array(item), meta: ListMeta })
const Region = named('Region', 'Provinsi atau kabupaten/kota.', z.strictObject({ code: AnyCode, name: Name }))
const RegionList = named('RegionList', 'Daftar provinsi, atau kabupaten/kota dalam satu provinsi.', listOf(Region))
const District = named('District', 'Kecamatan dengan kode pos semua desanya.',
  z.strictObject({ code: DistrictCode, name: Name, postal_codes: z.array(PostalCode) }))
const DistrictList = named('DistrictList', 'Kecamatan dalam satu kabupaten/kota.', listOf(District))
const Village = named('Village', 'Desa/kelurahan dengan kode posnya.', z.strictObject({ code: VillageCode, name: Name, postal_code: PostalCode }))
const VillageList = named('VillageList', 'Desa/kelurahan dalam satu kecamatan.', listOf(Village))

const Counts = named('Counts', 'Jumlah wilayah per tingkat dan jumlah kode pos.', z.strictObject({
  province: Count, regency: Count, district: Count, village: Count, postal_codes: Count,
}))
const sources = <T extends z.ZodType>(value: T) => z.strictObject({ wilayah: value, wilayah_kodepos: value })
const SourceEdited = sources(z.string().nullable().meta({ description: 'Waktu sumber terakhir diubah.', examples: ['2026-02-13 16:45:21'] }))
const SourceCommits = sources(z.string().meta({ description: 'Repositori dan commit sumber.', examples: ['cahyadsn/wilayah@1d4becadb3264f6616475f941a4840877c8f3661'] }))
const Source = z.string().meta({ description: 'Dasar hukum data.', examples: ['Kepmendagri No 300.2.2-2138 Tahun 2025'] })
const Attribution = z.string().meta({ description: 'Atribusi yang wajib dicantumkan (lisensi MIT).' })
const Version = named('Version', 'Versi data, sumber, jumlah, dan atribusi.', z.strictObject({
  version: DataVersion, source: Source, source_edited: SourceEdited, source_commits: SourceCommits, counts: Counts, attribution: Attribution,
}))

const DistrictExport = named('DistrictExport', 'Semua provinsi, kabupaten/kota, dan kecamatan dalam satu file. Baris berupa array.', z.strictObject({
  version: DataVersion, source: Source, attribution: Attribution,
  provinces: z.array(z.tuple([ProvinceCode, Name])),
  regencies: z.array(z.tuple([RegencyCode, Name])),
  districts: z.array(z.tuple([DistrictCode, Name, z.array(PostalCode)])),
}))
const VillageExport = named('VillageExport', 'Semua desa/kelurahan dalam satu provinsi. Baris berupa [kode, nama, kode_pos].', z.strictObject({
  version: DataVersion, source: Source, attribution: Attribution,
  province: z.tuple([ProvinceCode, Name]),
  villages: z.array(z.tuple([VillageCode, Name, PostalCode])),
}))

const RegionCode = AnyCode.meta({ description: 'Kode provinsi atau kabupaten/kota.', examples: ['35.78'] })
const AreaKm2 = z.number().positive().meta({ description: 'Luas dalam km².', examples: [350.54] })
const Population = named('Population', 'Jumlah penduduk.', z.strictObject({ male: Count, female: Count, total: Count }))
const Stats = named('Stats', 'Luas dan jumlah penduduk setiap provinsi dan kabupaten/kota. Baris berupa array; null bila sumbernya tidak punya angka itu.', z.strictObject({
  version: DataVersion,
  sources: z.strictObject({
    area: z.string().meta({ description: 'Sumber luas.', examples: ['Badan Informasi Geospasial berdasarkan Surat Deputi Bidang Informasi Geospasial Dasar …'] }),
    population: z.string().meta({ description: 'Sumber jumlah penduduk.', examples: ['Kepmendagri No 300.2.2-2138 Tahun 2025'] }),
  }),
  source_edited: z.strictObject({
    area: z.string().nullable().meta({ description: 'Waktu file sumber luas terakhir diubah.' }),
    population: z.string().nullable().meta({ description: 'Waktu file sumber penduduk terakhir diubah.' }),
  }),
  attribution: Attribution,
  indonesia: z.strictObject({
    area_km2: AreaKm2.nullable().meta({ description: 'Jumlah luas semua provinsi, km².' }),
    population: Population.nullable(),
  }),
  data: z.array(z.tuple([RegionCode, Name, AreaKm2.nullable(), Count.nullable(), Count.nullable(), Count.nullable()])
    .meta({ description: '[kode, nama, luas_km2, pria, wanita, total].' })),
}))

const changeHead = {
  version: DataVersion,
  previous: DataVersion.nullable().meta({ description: 'Versi pembandingnya; null untuk versi pertama yang diterbitkan.' }),
  source_edited: SourceEdited,
  source_commits: SourceCommits,
  counts: Counts,
}
const ChangeSummary = named('ChangeSummary', 'Satu versi data dan jumlah perubahannya.', z.strictObject({
  ...changeHead,
  changes: z.strictObject({
    added: Count, removed: Count, renamed: Count, postal: Count,
    stats: Count.optional().meta({ description: 'Provinsi dan kabupaten/kota yang luas atau penduduknya berubah; tidak ada di versi sebelum data ini terbit.' }),
  }),
}))
const ChangeList = named('ChangeList', 'Semua versi data, terbaru dulu.', z.strictObject({ data: z.array(ChangeSummary) }))
const ChangeEntry = named('ChangeEntry', 'Daftar lengkap perubahan satu versi data.', z.strictObject({
  ...changeHead,
  added: z.array(z.tuple([AnyCode, Name])).meta({ description: 'Wilayah baru: [kode, nama].' }),
  removed: z.array(z.tuple([AnyCode, Name])).meta({ description: 'Wilayah dihapus: [kode, nama].' }),
  renamed: z.array(z.tuple([AnyCode, Name, Name])).meta({ description: 'Berganti nama: [kode, lama, baru].' }),
  postal: z.array(z.tuple([VillageCode, PostalCode, PostalCode])).meta({ description: 'Desa berganti kode pos: [kode, lama, baru].' }),
  stats: z.array(z.tuple([RegionCode, Name])).optional()
    .meta({ description: 'Provinsi dan kabupaten/kota yang luas atau penduduknya berubah (atau baru ada): [kode, nama]. Tidak ada di versi sebelum data ini terbit.' }),
}))

const Path = z.string().meta({ description: 'Nama wilayah dan semua induknya, dari yang terkecil.', examples: ['Karang Pilang, Kota Surabaya, Jawa Timur'] })
const SearchHit = named('SearchHit', 'Satu wilayah yang cocok.', z.strictObject({ code: AnyCode, name: Name, level: Level, path: Path }))
const SearchResult = named('SearchResult', 'Hasil pencarian.', z.strictObject({
  query: z.string().meta({ description: 'Kata kunci yang dinormalkan.' }),
  corrected: z.string().optional().meta({ description: 'Ada bila tidak ada yang cocok dan kata yang salah ketik dibetulkan: kata kunci yang dipakai.' }),
  data: z.array(SearchHit),
}))
const RegionDetail = named('RegionDetail', 'Satu wilayah dengan induk, jalur, dan kode posnya.', z.strictObject({
  code: AnyCode, name: Name, level: Level, parents: z.array(Parent), path: Path,
  postal_codes: z.array(PostalCode).optional().meta({ description: 'Untuk kecamatan dan desa/kelurahan.' }),
  area_km2: AreaKm2.optional().meta({ description: 'Luas dalam km², untuk provinsi dan kabupaten/kota yang ada angkanya.' }),
  population: Population.optional().meta({ description: 'Jumlah penduduk, untuk provinsi dan kabupaten/kota yang ada angkanya.' }),
}))
const PostalLookup = named('PostalLookup', 'Desa/kelurahan yang memakai satu kode pos, per kecamatan.', z.strictObject({
  postal_code: PostalCode,
  districts: z.array(z.strictObject({
    code: DistrictCode, name: Name, path: Path,
    villages: z.array(z.strictObject({ code: VillageCode, name: Name })),
  })),
}))
const ErrorBody = named('Error', 'Galat, dengan alasannya dalam bahasa Indonesia.', z.strictObject({ error: z.string() }))

type Parameter = { name: string; in: 'path' | 'query'; required: boolean; description: string; schema: z.ZodType }
type Operation = {
  id: string
  path: string
  /** A static file (served as is), or an answer computed by the Worker (rate-limited). */
  kind: 'file' | 'worker'
  tag: string
  summary: string
  description: string
  parameters?: Parameter[]
  /** What a 200 answer parses as. */
  schema: z.ZodType
}

const pathParam = (name: string, description: string, schema: z.ZodType): Parameter => ({ name, in: 'path', required: true, description, schema })

const LISTS = 'Daftar per tingkat'
const EXPORTS = 'Ekspor'
const CHANGES = 'Perubahan data'
const LOOKUP = 'Pencarian dan pencocokan'
const STATS = 'Luas dan penduduk'

/** Every GET of the API. The tests check each route file and each generated file against this list. */
export const OPERATIONS: Operation[] = [
  { id: 'getVersion', path: '/version.json', kind: 'file', tag: LISTS, summary: 'Versi data', schema: Version,
    description: 'Versi data, sumber, jumlah per tingkat, dan atribusi. `version` berubah setiap kali datanya berubah.' },
  { id: 'listProvinces', path: '/provinces.json', kind: 'file', tag: LISTS, summary: 'Daftar provinsi', schema: RegionList, description: 'Semua provinsi.' },
  { id: 'listRegencies', path: '/regencies/{province}.json', kind: 'file', tag: LISTS, summary: 'Kabupaten/kota dalam provinsi', schema: RegionList,
    description: 'Kabupaten dan kota dalam satu provinsi.', parameters: [pathParam('province', 'Kode provinsi.', ProvinceCode)] },
  { id: 'listDistricts', path: '/districts/{regency}.json', kind: 'file', tag: LISTS, summary: 'Kecamatan dalam kabupaten/kota', schema: DistrictList,
    description: 'Kecamatan dalam satu kabupaten/kota, masing-masing dengan kode pos semua desanya.',
    parameters: [pathParam('regency', 'Kode kabupaten/kota.', RegencyCode)] },
  { id: 'listVillages', path: '/villages/{district}.json', kind: 'file', tag: LISTS, summary: 'Desa/kelurahan dalam kecamatan', schema: VillageList,
    description: 'Desa dan kelurahan dalam satu kecamatan, masing-masing dengan kode posnya.',
    parameters: [pathParam('district', 'Kode kecamatan.', DistrictCode)] },
  { id: 'exportDistricts', path: '/export/districts.json', kind: 'file', tag: EXPORTS, summary: 'Ekspor provinsi sampai kecamatan', schema: DistrictExport,
    description: 'Semua provinsi, kabupaten/kota, dan kecamatan beserta kode posnya dalam satu file, untuk sinkronisasi. '
      + 'Induk sebuah kode adalah kode itu tanpa segmen terakhirnya.' },
  { id: 'exportVillages', path: '/export/villages/{province}.json', kind: 'file', tag: EXPORTS, summary: 'Ekspor desa/kelurahan per provinsi', schema: VillageExport,
    description: 'Semua desa/kelurahan dalam satu provinsi beserta kode posnya.', parameters: [pathParam('province', 'Kode provinsi.', ProvinceCode)] },
  { id: 'getStats', path: '/stats.json', kind: 'file', tag: STATS, summary: 'Luas dan jumlah penduduk', schema: Stats,
    description: 'Luas (km²) dan jumlah penduduk (pria, wanita, total) setiap provinsi dan kabupaten/kota, serta Indonesia, dalam '
      + 'satu file. Kecamatan dan desa/kelurahan tidak punya angka ini di sumbernya. Angka yang sama ada di detail `/regions/{code}`.' },
  { id: 'listChanges', path: '/changes.json', kind: 'file', tag: CHANGES, summary: 'Daftar versi data', schema: ChangeList,
    description: 'Setiap versi data, terbaru dulu, dengan jumlah wilayah yang ditambah, dihapus, berganti nama, atau berganti kode pos '
      + 'dibanding versi `previous`.' },
  { id: 'getChanges', path: '/changes/{version}.json', kind: 'file', tag: CHANGES, summary: 'Perubahan satu versi data', schema: ChangeEntry,
    description: 'Daftar lengkap perubahan satu versi data.', parameters: [pathParam('version', 'Versi data.', DataVersion)] },
  { id: 'search', path: '/search', kind: 'worker', tag: LOOKUP, summary: 'Cari wilayah', schema: SearchResult,
    description: 'Mencari nama di semua tingkat. Setiap kata harus menjadi awal sebuah kata di nama wilayah atau induknya, minimal 3 huruf. '
      + 'Hasil yang namanya memuat semua kata didahulukan, lalu tingkat yang lebih tinggi. Bila tidak ada yang cocok, kata yang salah '
      + 'ketik dan ejaan lama dibetulkan lalu dicari ulang; jawabannya membawa `corrected`.',
    parameters: [
      { name: 'q', in: 'query', required: true, description: 'Kata kunci, minimal 3 huruf.', schema: z.string().max(MAX_QUERY).meta({ examples: ['karang pilang'] }) },
      { name: 'level', in: 'query', required: false, description: `Tingkat yang dicari, boleh beberapa dipisah koma: ${LEVELS.join(', ')}.`,
        schema: z.string().meta({ examples: ['district,village'] }) },
      { name: 'limit', in: 'query', required: false, description: 'Jumlah hasil paling banyak.',
        schema: z.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT) },
    ] },
  { id: 'getRegion', path: '/regions/{code}', kind: 'worker', tag: LOOKUP, summary: 'Detail satu kode', schema: RegionDetail,
    description: 'Nama, tingkat, induk, jalur lengkap, kode pos (untuk kecamatan dan desa), serta luas dan jumlah penduduk (untuk '
      + 'provinsi dan kabupaten/kota) dari kode di tingkat mana pun.',
    parameters: [pathParam('code', 'Kode wilayah.', AnyCode)] },
  { id: 'lookupPostalCode', path: '/postal-codes/{postal_code}', kind: 'worker', tag: LOOKUP, summary: 'Wilayah dari kode pos', schema: PostalLookup,
    description: 'Desa/kelurahan yang memakai sebuah kode pos, dikelompokkan per kecamatan.',
    parameters: [pathParam('postal_code', 'Kode pos.', PostalCode)] },
]

/** The MCP endpoint, described for completeness: its protocol is JSON-RPC (Model Context Protocol), not REST. */
export const MCP_PATH = '/mcp'
/** This document's own path. */
export const OPENAPI_PATH = '/openapi.json'

const schemaOf = (schema: z.ZodType) => {
  const { $schema: _, ...json } = z.toJSONSchema(schema, { target: 'draft-2020-12' }) as Record<string, unknown>
  return json
}
const componentUri = (id: string) => `#/components/schemas/${id}`
const ref = (schema: z.ZodType) => ({ $ref: componentUri(registry.get(schema)!.id) })
const json = (schema: unknown, description: string) => ({ description, content: { 'application/json': { schema } } })
const error = (description: string) => json(ref(ErrorBody), description)

let components: Record<string, unknown> | undefined
function componentSchemas() {
  if (!components) {
    const all = z.toJSONSchema(registry, { target: 'draft-2020-12', uri: componentUri }).schemas as Record<string, Record<string, unknown>>
    components = Object.fromEntries(Object.entries(all).map(([id, { $schema: _, $id: __, ...schema }]) => [id, schema]))
  }
  return components
}

function operationOf(operation: Operation) {
  const cached = { description: 'Tidak berubah sejak `ETag` yang dikirim di `If-None-Match`.' }
  const responses: Record<string, unknown> = {
    200: { ...json(ref(operation.schema), 'Berhasil.'), headers: { ETag: { $ref: '#/components/headers/ETag' } } },
    304: cached,
  }
  if (operation.kind === 'file') {
    responses[404] = error('Tidak ada file untuk kode itu.')
  } else {
    responses[400] = error('Kode atau parameter salah bentuk.')
    responses[404] = error('Kode tidak ditemukan.')
    responses[429] = { ...error('Terlalu banyak permintaan.'), headers: { 'Retry-After': { $ref: '#/components/headers/RetryAfter' } } }
    responses[503] = error('Data wilayah belum tersedia.')
  }
  return {
    get: {
      operationId: operation.id,
      tags: [operation.tag],
      summary: operation.summary,
      description: operation.description,
      ...(operation.parameters ? { parameters: operation.parameters.map(({ schema, ...parameter }) => ({ ...parameter, schema: schemaOf(schema) })) } : {}),
      responses,
    },
  }
}

/** The document for an installation whose API answers at `base` (`https://…/api/v1`). */
export function openApiDocument(base: string, appVersion: string, attribution: string | null) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'API Wilayah Indonesia',
      version: appVersion,
      description: 'Kode dan nama provinsi, kabupaten/kota, kecamatan, dan desa/kelurahan di Indonesia beserta kode posnya. '
        + 'Hanya baca, tanpa akun atau kunci API, CORS `*`. Pencarian, detail, kode pos, dan MCP dibatasi 120 permintaan per menit '
        + 'per alamat IP. Teks lisensi data lengkap: `/LICENSE-DATA.txt`. Path di bawah `/_index/` adalah indeks internal dan tidak '
        + 'dijelaskan di sini.'
        + (attribution ? `\n\n${attribution}` : ''),
      license: { name: 'MIT (data: Cahya DSN)', identifier: 'MIT' },
    },
    servers: [{ url: base }],
    tags: [LISTS, EXPORTS, STATS, CHANGES, LOOKUP, 'MCP'].map(name => ({ name })),
    paths: {
      ...Object.fromEntries(OPERATIONS.map(operation => [operation.path, operationOf(operation)])),
      [MCP_PATH]: {
        post: {
          operationId: 'mcp',
          tags: ['MCP'],
          summary: 'Server MCP untuk aplikasi AI',
          description: 'Model Context Protocol lewat Streamable HTTP, tanpa sesi dan tanpa autentikasi. Isinya pesan JSON-RPC 2.0, '
            + 'satu per permintaan (bukan batch), paling besar 16 KiB. Tool: `wilayah.search`, `wilayah.region`, `wilayah.children`, '
            + '`wilayah.postalCode`.',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['jsonrpc', 'method'], properties: { jsonrpc: { const: '2.0' }, method: { type: 'string' } } } } } },
          responses: {
            200: json({ type: 'object' }, 'Jawaban JSON-RPC.'),
            202: { description: 'Notifikasi diterima (tanpa isi).' },
            400: error('Bukan JSON, atau berupa batch.'),
            413: error('Permintaan lebih dari 16 KiB.'),
            429: { ...error('Terlalu banyak permintaan.'), headers: { 'Retry-After': { $ref: '#/components/headers/RetryAfter' } } },
          },
        },
      },
    },
    components: {
      schemas: componentSchemas(),
      headers: {
        ETag: { description: 'Kirim kembali di `If-None-Match` untuk mendapat `304` bila tidak berubah.', schema: { type: 'string' } },
        RetryAfter: { description: 'Detik sebelum mencoba lagi.', schema: { type: 'integer' } },
      },
    },
  }
}

const templateOf = (path: string) => new RegExp(`^${path.replace(/[.]/g, '\\.').replace(/\{\w+\}/g, '[^/]+')}$`)
const FILE_TEMPLATES = OPERATIONS.filter(operation => operation.kind === 'file').map(operation => ({ operation, pattern: templateOf(operation.path) }))

/** The operation that describes a generated file (`regencies/35.json`), or undefined. */
export const fileOperation = (file: string) => FILE_TEMPLATES.find(({ pattern }) => pattern.test(`/${file}`))?.operation
