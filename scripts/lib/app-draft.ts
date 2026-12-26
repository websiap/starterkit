// The drafts of docs/installer/content/ (one Markdown file per app): read and checked against the installer's own
// limits, and compared with what an installer has. Pure: text in, changes out. Used by scripts/enter-draft.ts and
// src/features/installer/draft.test.ts.
import {
  APP_LIMITS, EMPTY_PAGE, PAGE_LIMITS, parseAppInput, parseAppPage, parseScreenshotInput, SCREENSHOT_LIMITS, SENT_WHEN, shownNotes, VERSION,
  type AdminApp, type AppInput, type AppPage, type DataSent, type Screenshot,
} from '../../src/features/installer/contract'
import { DEFAULT_ICON } from '../../src/features/installer/icons'

export type DraftPicture = { file: string; caption: string; kind: Screenshot['kind'] }
/** Only what the file holds: a page field that is not here keeps its value in the installer. */
export type Draft = { page: Partial<AppPage>; notes: Record<string, string>; pictures: DraftPicture[] }

const TEXTS = { 'Ringkasan satu baris': 'summary', 'Kalimat pembuka': 'tagline', 'Alamat demo': 'demo_url' } as const
const LISTS = { 'Untuk siapa': 'audience', 'Yang bisa dilakukan': 'features' } as const
const SENT = 'Dikirim ke mana'
const PICTURES = 'Tangkapan layar'
/** What each page field is called at /admin/rilis and in the drafts. */
export const FIELD_LABELS: Record<keyof AppPage, string> = {
  summary: 'Ringkasan satu baris', tagline: 'Kalimat pembuka', audience: 'Untuk siapa', features: 'Yang bisa dilakukan',
  demo_url: 'Alamat demo', data_sent: SENT, data_sent_version: 'Diperiksa pada versi',
}

type Part = { title: string; lines: string[]; blocks: string[] }

/** The `##` parts of a draft. A heading inside a fenced block is text. */
function partsOf(markdown: string, problems: string[]): Part[] {
  const parts: Part[] = []
  let part: Part | null = null
  let block: string[] | null = null
  for (const line of markdown.split(/\r?\n/)) {
    if (block) {
      if (line.trim() !== '```') { block.push(line); continue }
      part?.blocks.push(block.join('\n').trim())
      block = null
    } else if (line.startsWith('```')) block = []
    else if (/^# /.test(line)) part = null
    else if (line.startsWith('## ')) parts.push(part = { title: line.slice(3).trim(), lines: [], blocks: [] })
    else part?.lines.push(line)
  }
  if (block) problems.push(`Ada kotak teks yang tidak ditutup${part ? ` di "${part.title}"` : ''}.`)
  return parts
}

/** The rows of the table under exactly these headings, or null when the part has none. */
function table(part: Part, headings: string[], problems: string[]): string[][] | null {
  const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll('\\|', '|'))
  const at = part.lines.findIndex(line => line.startsWith('|') && cells(line).join('|') === headings.join('|'))
  if (at < 0) return null
  const rows: string[][] = []
  for (const line of part.lines.slice(at + 2)) {
    if (!line.startsWith('|')) break
    const row = cells(line)
    if (row.length !== headings.length) problems.push(`"${part.title}": baris tabel ini tidak punya ${headings.length} kolom: ${line}`)
    else rows.push(row)
  }
  return rows
}

/** Reads and checks the whole draft of `usecase`. Every problem is told at once, in Indonesian. */
export function parseDraft(usecase: string, markdown: string): { draft: Draft } | { problems: string[] } {
  const problems: string[] = []
  const draft: Draft = { page: {}, notes: {}, pictures: [] }
  const seen = new Set<string>()
  for (const part of partsOf(markdown, problems)) {
    const { title, blocks } = part
    if (seen.has(title)) problems.push(`Bagian "${title}" ada dua kali.`)
    seen.add(title)
    if (blocks.length > 1) problems.push(`Bagian "${title}" punya lebih dari satu kotak teks.`)
    const text = blocks[0]
    if (VERSION.test(title)) {
      if (!text) problems.push(`Catatan ${title} kosong.`)
      else if (text.length > APP_LIMITS.notes) problems.push(`Catatan ${title}: ${text.length} karakter, paling banyak ${APP_LIMITS.notes}.`)
      else draft.notes[title] = text
    } else if (Object.hasOwn(TEXTS, title)) {
      if (text) draft.page[TEXTS[title as keyof typeof TEXTS]] = text
    } else if (Object.hasOwn(LISTS, title)) {
      if (text) draft.page[LISTS[title as keyof typeof LISTS]] = text.split('\n')
    } else if (title === SENT) {
      const version = /Diperiksa pada versi: `([^`]+)`/.exec(part.lines.join('\n'))?.[1]
      if (!version) problems.push(`"${SENT}": tulis versi yang diperiksa (Diperiksa pada versi: \`1.2.3\`).`)
      const whens = Object.entries(SENT_WHEN)
      const sent: DataSent[] = []
      for (const [service, what, label] of table(part, ['Layanan', 'Data yang dikirim', 'Kapan'], problems) ?? []) {
        const when = whens.find(([, name]) => name === label)?.[0] as DataSent['when'] | undefined
        if (when) sent.push({ service: service!, what: what!, when })
        else problems.push(`"${SENT}", ${service}: "${label}" tidak dikenal. Pilih: ${whens.map(([, name]) => name).join(', ')}.`)
      }
      if (version) Object.assign(draft.page, { data_sent: sent, data_sent_version: version })
    } else if (title === PICTURES) {
      const rows = table(part, ['File', 'Kind', 'Caption'], problems)
      if (!rows) problems.push(`"${PICTURES}": tabel File, Kind, Caption tidak ada.`)
      for (const [cell, kind, caption] of rows ?? []) {
        const file = cell!.replace(/^`|`$/g, '')
        const checked = parseScreenshotInput({ caption, kind })
        if (!file.startsWith(`${usecase}/`) || !/^[a-z0-9-]+\/[a-z0-9-]+\.(png|jpe?g|webp)$/.test(file)) problems.push(`Gambar "${file}": harus PNG, JPEG, atau WebP di folder ${usecase}/.`)
        else if ('error' in checked) problems.push(`Gambar "${file}": ${checked.error}`)
        else if (draft.pictures.some(picture => picture.file === file || samePlace(picture, checked.data))) problems.push(`Gambar "${file}": berkas atau keterangannya dipakai dua kali.`)
        else draft.pictures.push({ file, caption: checked.data.caption, kind: checked.data.kind })
      }
      if (draft.pictures.length > SCREENSHOT_LIMITS.perApp) problems.push(`Paling banyak ${SCREENSHOT_LIMITS.perApp} gambar, draf ini punya ${draft.pictures.length}.`)
    } else if (blocks.length) problems.push(`Bagian "${title}" tidak dikenal. Periksa ejaan judulnya.`)
  }
  const long = (['audience', 'features'] as const).flatMap(key => (draft.page[key] ?? []).filter(line => line.trim().length > PAGE_LIMITS[key].length).map(line => `"${FIELD_LABELS[key]}": baris terlalu panjang: ${line}`))
  problems.push(...long)
  const page = parseAppPage({ ...EMPTY_PAGE, ...draft.page })
  if ('error' in page) problems.push(page.error)
  if (!problems.length && !Object.keys(draft.page).length && !Object.keys(draft.notes).length && !draft.pictures.length) problems.push('Draf ini tidak berisi apa pun yang bisa dimasukkan.')
  if (problems.length || 'error' in page) return { problems }
  // The cleaned values, as the installer would store them, so that a second run finds them equal.
  draft.page = Object.fromEntries(Object.keys(draft.page).map(key => [key, page.data[key as keyof AppPage]]))
  return { draft }
}

const samePlace = (a: Pick<Screenshot, 'caption' | 'kind'>, b: Pick<Screenshot, 'caption' | 'kind'>) => a.caption === b.caption && a.kind === b.kind

export type FieldChange = { label: string; old: string[]; new: string[] }
export type Changes = {
  /** The whole body for PUT /api/admin/releases/:usecase, or null when the page stays as it is. */
  save: AppInput | null
  fields: FieldChange[]
  notes: { version: string; old: string; new: string }[]
  pictures: DraftPicture[]
  /** Pictures the installer has and the draft does not: left alone. */
  otherPictures: Screenshot[]
  /** What the draft asks for and this run leaves out, and why. */
  skipped: string[]
}

const linesOf = (value: AppPage[keyof AppPage]): string[] => value === null ? []
  : typeof value === 'string' ? [value]
    : value.map(item => typeof item === 'string' ? item : `${item.service}: ${item.what} (${SENT_WHEN[item.when]})`)

/**
 * What entering `draft` changes in `app`. `hashes` tells a picture by its content: draft files by path and the
 * installer's pictures by key. One with the same caption and kind counts as entered too, whatever its content.
 */
export function changesFor(draft: Draft, app: AdminApp, hashes: Map<string, string> = new Map()): Changes {
  const { settings } = app
  const skipped: string[] = []
  const wanted = { ...draft.page }
  if (wanted.data_sent_version && !app.versions.includes(wanted.data_sent_version)) {
    skipped.push(`${SENT}: versi ${wanted.data_sent_version} tidak ada di WebSIAP.`)
    delete wanted.data_sent
    delete wanted.data_sent_version
  }
  const current = settings?.page ?? EMPTY_PAGE
  const page = { ...current, ...wanted }
  const fields = (Object.keys(FIELD_LABELS) as (keyof AppPage)[])
    .filter(key => JSON.stringify(linesOf(current[key])) !== JSON.stringify(linesOf(page[key])))
    .map(key => ({ label: FIELD_LABELS[key], old: linesOf(current[key]), new: linesOf(page[key]) }))
  // The route replaces everything it is sent, so what the draft does not hold goes back as it was. An app nobody saved
  // yet starts as the form at /admin/rilis does: hidden, with its newest version.
  const save = parseAppInput(settings ?? { visible: false, offered_version: app.latest.version, title: null, description: null, sort: 0, featured: false, icon: DEFAULT_ICON })
  if (!save) throw new Error('Pilihan admin untuk aplikasi ini tidak terbaca. Skrip ini mungkin lebih lama atau lebih baru dari situsnya.')

  const notes: Changes['notes'] = []
  for (const [version, text] of Object.entries(draft.notes)) {
    const old = shownNotes(app.notes[version], app.packageNotes?.[version]) ?? ''
    if (!app.versions.includes(version)) skipped.push(`Catatan ${version}: versi itu tidak ada di WebSIAP.`)
    else if (old !== text) notes.push({ version, old, new: text })
  }

  const have = settings?.screenshots ?? []
  const entered = (picture: DraftPicture, shot: Screenshot) => samePlace(picture, shot) || (hashes.has(shot.key) && hashes.get(shot.key) === hashes.get(picture.file))
  const missing = draft.pictures.filter(picture => !have.some(shot => entered(picture, shot)))
  const room = Math.max(0, SCREENSHOT_LIMITS.perApp - have.length)
  for (const { file } of missing.slice(room)) skipped.push(`Gambar ${file}: sudah ada ${SCREENSHOT_LIMITS.perApp} gambar, tidak ada tempat lagi.`)
  return {
    save: fields.length ? { ...save, page } : null, fields, notes, pictures: missing.slice(0, room),
    otherPictures: have.filter(shot => !draft.pictures.some(picture => entered(picture, shot))), skipped,
  }
}

export const nothingToDo = (changes: Changes) => !changes.save && !changes.notes.length && !changes.pictures.length

/** Text from a site, safe to print: no control characters that could change the terminal. */
export const printable = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ')

/** The changes as a short list in Indonesian. */
export function describe(changes: Changes): string[] {
  const change = (label: string, old: string[], next: string[]) => {
    const gone = old.filter(line => !next.includes(line)), added = next.filter(line => !old.includes(line))
    if (old.length <= 1 && next.length <= 1) return [`  ${label}: ${old[0] ?? '(kosong)'} -> ${next[0] ?? '(kosong)'}`]
    if (!old.length) return [`  ${label}: (kosong) -> ${next.length} baris`, ...next.map(line => `    + ${line}`)]
    return [`  ${label}: DIGANTI${gone.length || added.length ? '' : ', hanya urutannya'}`, ...gone.map(line => `    - ${line}`), ...added.map(line => `    + ${line}`)]
  }
  const rows = (text: string) => text.split('\n').filter(line => line.trim())
  return [
    ...changes.fields.length ? ['Halaman aplikasi:', ...changes.fields.flatMap(field => change(field.label, field.old, field.new))] : [],
    ...changes.notes.length ? ['Catatan rilis:', ...changes.notes.flatMap(note => note.old ? change(note.version, rows(note.old), rows(note.new)) : [`  ${note.version}: (kosong) -> ${rows(note.new).length} baris`])] : [],
    ...changes.pictures.length ? ['Gambar yang ditambahkan:', ...changes.pictures.map(picture => `  + ${picture.file} (${picture.kind}): ${picture.caption}`)] : [],
    ...changes.otherPictures.length ? ['Gambar lain yang sudah ada dan dibiarkan (gambar pertama di halaman tidak berubah):', ...changes.otherPictures.map(shot => `  = (${shot.kind}) ${shot.caption}`)] : [],
    ...changes.skipped.length ? ['Dilewati:', ...changes.skipped.map(line => `  ! ${line}`)] : [],
  ].map(printable)
}
