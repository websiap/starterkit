// The Markdown round trip of the visual editor (SPEC §7.2, CMS-15): what it opens shows the same after it writes it
// back, what it cannot hold stays plain text, and text typed in it is never read as Markdown syntax.
import { describe, expect, it } from 'vitest'
import { editedMarkdown, toDocument, toMarkdown, visualDocument, type Doc } from './markdown/document'
import { renderMarkdown, sameRendering } from './markdown/render'

/** Opens visually: old entries, MCP drafts, and what the editor writes itself. */
const REPRESENTABLE: Record<string, string> = {
  empty: '',
  paragraphs: 'Satu paragraf.\n\nParagraf kedua\nyang dipatah di sumbernya.',
  headings: '# Satu\n\n## Dua\n\n### Tiga\n\n#### Empat\n\n##### Lima\n\n###### Enam',
  setext: 'Judul besar\n===\n\nJudul kecil\n---',
  headingWithMarks: '## Kopi **Gayo** dari _Aceh_ #1',
  emphasis: '**tebal**, __tebal juga__, *miring*, _miring juga_, ***keduanya***, dan ~~coret~~.',
  nestedMarks: '**tebal dengan *miring* di dalam** dan *miring dengan **tebal** di dalam*',
  intraword: 'snake_case_name, 2*3*4 = 24, dan harga_jual tetap.',
  bullets: '- satu\n- dua\n- tiga',
  otherBullets: '* satu\n* dua\n\nlalu\n\n+ tiga',
  adjacentLists: '- satu\n- dua\n\n* tiga\n* empat',
  nestedList: '- satu\n  - dalam satu\n  - dalam dua\n- dua\n\n1. pertama\n2. kedua\n   - anak',
  looseList: '- satu\n\n- dua\n\n  paragraf kedua milik dua\n\n- tiga',
  ordered: '1. satu\n2. dua\n3. tiga',
  orderedFromFive: '5. lima\n6. enam',
  orderedParen: '1) satu\n2) dua',
  orderedSameNumber: '1. satu\n1. dua\n1. tiga',
  emptyItem: '- satu\n-\n- tiga',
  quote: '> Kutipan **tebal**\n> dua baris.\n>\n> Paragraf kedua.\n>\n> - daftar\n> - di kutipan',
  nestedQuote: '> luar\n>\n> > dalam',
  twoQuotes: '> satu\n\n> dua',
  links: '[situs](https://contoh.id "Judulnya"), [relatif](/katalog), [surel](mailto:halo@contoh.id), [telepon](tel:+62812)',
  linkWithMarks: '[**tebal** di tautan](/a) dan **[tautan tebal](/b)**',
  linkSpaces: '[berkas](</dokumen kami.pdf>) dan [kurung](https://id.wikipedia.org/wiki/Kopi_(minuman))',
  autolinks: '<https://contoh.id/a_b> dan <halo@contoh.id>',
  bareUrl: 'Buka https://contoh.id/a_b_c?x=1&y=2 sekarang.',
  unsafeLink: '[klik](javascript:alert(1)) dan [data](data:text/html,x)',
  images: 'Lihat ![Biji *kopi*](/media/3) ini, ![a](/media/4 "judul") dan [![b](/media/5)](/katalog).\n\n| ![c](/media/6) |\n|---|\n| **![d](/media/7)** |',
  outsideImage: '![logo](https://luar.contoh/logo.png) di awal dan ![x](https://luar.contoh/x.png "judul")',
  code: 'Jalankan `npm run dev` lalu ``a ` b`` dan **`tebal`** serta [`kode`](/k).',
  fence: '```js\nconst a = `x`\n\n  return a\n```\n\n~~~\n```\n~~~\n\n    indented()',
  rule: 'atas\n\n---\n\n***\n\nbawah',
  hardBreaks: 'baris satu  \nbaris dua\\\nbaris tiga',
  table: '| Nama | Harga |\n| :--- | ---: |\n| Kopi | Rp 10.000 |\n| Teh \\| susu | **8.000** |',
  tableNoPipes: 'a | b\n:-:|---\n1 | `x\\|y`\n2',
  tableEmpty: '|   | b |\n|---|---|\n|   |   |',
  escapes: '\\*bukan miring\\*, \\# bukan judul, 1\\. bukan daftar, \\[bukan tautan\\](x), dan \\\\ garis miring.',
  rawHtml: '<div class="x">HTML mentah</div>\n\nteks <b>tebal</b> <!-- komentar -->',
  entities: '&copy; 2027 &amp; seterusnya &#169; AT&T R&D',
  angle: 'a < b > c, x <- y, dan <3',
  unicode: 'Kopi ☕ — “petik” … émoji 🎉 日本語',
  crlf: '# Judul\r\n\r\nbaris\r\nkedua\r\n\r\n- a\r\n- b',
  tabs: 'kata\tdengan\ttab',
  mixed: '## Resep\n\nBahan:\n\n1. 15 g kopi\n2. 250 ml air\n\n> Catatan: air **90–96 °C**.\n\nLihat [resep lain](/posts/lain).',
}

/** Stays plain text: the editor would change what these show, or drop part of them. */
const PLAIN: Record<string, string> = {
  referenceLink: 'Lihat [situs][a].\n\n[a]: https://contoh.id',
  unusedReference: 'Teks.\n\n[tak-dipakai]: https://contoh.id',
  headingInItem: '- # judul di daftar',
  quoteFirstInItem: '- > kutipan di daftar',
  tableInsideItemFirst: '- | a |\n  |---|\n  | 1 |',
  emptyHeading: '##',
  ruleInItem: '- ___',
}

describe('opening Markdown in the visual editor', () => {
  for (const [name, source] of Object.entries(REPRESENTABLE)) {
    it(`keeps what "${name}" shows, and writes it the same way again`, () => {
      const doc = visualDocument(source)
      expect(doc, renderMarkdown(source)).not.toBeNull()
      const written = toMarkdown(doc!)
      expect(sameRendering(written, source), `${JSON.stringify(written)}\n${renderMarkdown(written)}\n${renderMarkdown(source)}`).toBe(true)
      expect(toMarkdown(visualDocument(written)!)).toBe(written)
    })
  }

  for (const [name, source] of Object.entries(PLAIN)) {
    it(`leaves "${name}" as plain text`, () => expect(visualDocument(source)).toBeNull())
  }

  it('tells a changed rendering from the same one', () => {
    expect(sameRendering('- a\n- b', '* a\n* b')).toBe(true)
    expect(sameRendering('a\nb', 'a b')).toBe(true)
    expect(sameRendering('- a\n- b', '- a\n\n- b')).toBe(false)
    expect(sameRendering('*a*', 'a')).toBe(false)
    expect(sameRendering('**[a](/b)**', '[**a**](/b)')).toBe(true)
    expect(sameRendering('**a** b', '**a b**')).toBe(false)
    expect(sameRendering('[a](/b)', '[a](/c)')).toBe(false)
    expect(sameRendering('```\na  b\n```', '```\na b\n```')).toBe(false)
  })

  it('keeps the stored text while nothing was changed', () => {
    const source = '* satu\r\n* dua\r\n\r\nJudul\r\n==='
    const opened = visualDocument(source)!
    expect(editedMarkdown(source, opened, structuredClone(opened))).toBe(source)
    // An empty paragraph the editor adds at the end is no edit.
    expect(editedMarkdown(source, opened, { ...opened, content: [...opened.content!, { type: 'paragraph' }] })).toBe(source)
    const edited = structuredClone(opened)
    edited.content!.push({ type: 'paragraph', content: [{ type: 'text', text: 'baru' }] })
    expect(editedMarkdown(source, opened, edited)).toBe('- satu\n- dua\n\n# Judul\n\nbaru')
  })
})

const text = (value: string, ...marks: string[]) => ({ type: 'text', text: value, ...(marks.length ? { marks: marks.map(type => ({ type })) } : {}) })
const paragraph = (...content: Doc[]): Doc => ({ type: 'paragraph', content })
const doc = (...content: Doc[]): Doc => ({ type: 'doc', content })
/** What a reader of the document sees: each block's text, and which characters carry which marks. */
function seen(node: Doc): unknown {
  if (node.type === 'text') return [...node.text!].map(char => [char, /\s/.test(char) ? '' : (node.marks ?? []).map(mark => mark.type).sort().join()])
  const inside = (node.content ?? []).flatMap(child => child.type === 'text' ? seen(child) as unknown[] : [seen(child)])
  return [node.type, inside]
}

describe('text typed in the visual editor', () => {
  const TYPED = [
    '# bukan judul', '## bukan', '1. bukan daftar', '2027. Tahun baru', '10) sepuluh', '- bukan poin', '+ bukan poin', '* bukan poin', '> bukan kutipan',
    '---', '***', '___', '===', '~~~', '```', '`bukan kode`', '*bukan miring*', '**bukan tebal**', '_bukan_', '~~bukan coret~~', '[bukan](tautan)', '![bukan](gambar)',
    '<div>', '<https://contoh.id>', '<!-- x -->', '&copy; &#1; &x', 'a \\ b', 'akhir \\', '| a | b |', '|---|---|', ':--', '[a]: https://contoh.id', 'snake_case_ _x', '3 * 4 * 5',
    'judul #', '<b>', 'AT&T', '100%', 'a~b~c',
  ]
  it.each(TYPED)('stays text: %s', (typed) => {
    for (const source of [doc(paragraph(text(typed))), doc({ type: 'heading', attrs: { level: 2 }, content: [text(typed)] }), doc({ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text(typed))] }] }),
      doc({ type: 'blockquote', content: [paragraph(text(typed), { type: 'hardBreak' }, text(typed))] }),
      doc({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', content: [paragraph(text(typed))] }] }, { type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph(text(typed))] }] }] })]) {
      const written = toMarkdown(source)
      expect(seen(toDocument(written)!), JSON.stringify(written)).toEqual(seen(source))
      expect(visualDocument(written), `stays visual: ${JSON.stringify(written)}`).not.toBeNull()
    }
  })

  it('never changes the words, whatever was formatted', () => {
    // A seeded generator, so a failure repeats.
    let seed = 7
    const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
    const alphabet = ['a', 'b', 'k', ' ', ' ', '*', '_', '`', '[', ']', '(', ')', '#', '-', '+', '.', '1', '!', '<', '>', '&', ';', '~', '|', '\\', '"', ':', '=', '“', '\u00e9']
    const word = () => Array.from({ length: 1 + random(8) }, () => alphabet[random(alphabet.length)]).join('')
    const marks = () => ['bold', 'italic', 'strike', 'code'].filter(() => random(5) === 0)
    let formatted = 0
    let kept = 0
    for (let round = 0; round < 1500; round += 1) {
      const runs = Array.from({ length: 1 + random(4) }, () => text(word(), ...marks()))
      const source = doc(paragraph(...runs))
      const written = toMarkdown(source)
      const back = toDocument(written)!
      const words = (node: Doc) => (node.content ?? []).flatMap(block => block.content ?? []).map(run => run.text ?? '').join('').trim()
      expect(words(back), JSON.stringify({ runs, written })).toBe(words(source))
      expect(back.content?.length ?? 0, JSON.stringify(written)).toBeLessThanOrEqual(1)
      expect(visualDocument(written), `stays visual: ${JSON.stringify(written)}`).not.toBeNull()
      if (runs.some(run => run.marks)) {
        formatted += 1
        if (JSON.stringify(seen(back)).includes('bold') || JSON.stringify(seen(back)).includes('italic') || JSON.stringify(seen(back)).includes('strike') || JSON.stringify(seen(back)).includes('code')) kept += 1
      }
    }
    // Markdown cannot express every mix of punctuation and emphasis, but most formatting must survive.
    expect(kept / formatted).toBeGreaterThan(0.9)
  })

  it('keeps ordinary formatting exactly', () => {
    const source = doc(
      paragraph(text('Kopi '), text('Gayo', 'bold'), text(' dari '), text('Aceh', 'italic'), text(', '), text('murah', 'strike'), text(' '), text('dan', 'bold'), text('enak', 'italic'), text(' '), text('x = 1', 'code')),
      paragraph(text('semua', 'bold', 'italic'), text(' tebal', 'bold')),
    )
    expect(toMarkdown(source)).toBe('Kopi **Gayo** dari *Aceh*, ~~murah~~ **dan***enak* `x = 1`\n\n***semua* tebal**')
    expect(seen(toDocument(toMarkdown(source))!)).toEqual(seen(source))
  })

  it('writes the structures the toolbar makes', () => {
    const item = (value: string, ...rest: Doc[]): Doc => ({ type: 'listItem', content: [paragraph(text(value)), ...rest] })
    const source = doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('Judul')] },
      { type: 'bulletList', content: [item('a', { type: 'orderedList', attrs: { start: 1 }, content: [item('satu')] }), item('b')] },
      { type: 'bulletList', content: [item('c')] },
      { type: 'blockquote', content: [paragraph(text('kutip'))] },
      paragraph(),
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', attrs: { align: 'right' }, content: [paragraph(text('h'))] }] }, { type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph(text('a|b'))] }] }] },
    )
    expect(toMarkdown(source)).toBe('## Judul\n\n- a\n  1. satu\n- b\n\n* c\n\n> kutip\n\n| h |\n| ---: |\n| a\\|b |')
  })
})
