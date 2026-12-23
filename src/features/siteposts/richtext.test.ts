// TC-57: only listed nodes, marks, attributes, and link schemes are stored, and the blocks made of a document are those of the
// vectors the connector is held to (wordpress/jagawp-connector/tests/vectors.php). The first part comes from ruangtim's tests.
import { describe, expect, it } from 'vitest'
import vectors from '../../../wordpress/jagawp-connector/tests/vectors.json'
import { blocksOf } from './blocks'
import { parseRichDoc, plainTextOfRich, safeHref, type RichDoc } from './richtext'

const doc = (...content: unknown[]) => ({ type: 'doc', content })
const p = (...content: unknown[]) => ({ type: 'paragraph', content })
const text = (text: string, ...marks: unknown[]) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) })

describe('the stored document (TC-57)', () => {
  it('keeps known nodes and marks, and drops every attribute it does not know', () => {
    expect(parseRichDoc({ ...doc(
      { type: 'heading', attrs: { level: 1, onclick: 'x' }, content: [text('Judul')] },
      p({ ...text('tautan', { type: 'link', attrs: { href: 'https://contoh.id/a', target: '_top', class: 'x' } }), extra: 1 }),
      { type: 'orderedList', attrs: { start: 3, type: 'a' }, content: [{ type: 'listItem', content: [p(text('satu', { type: 'bold', attrs: { x: 1 } }))] }] },
      { type: 'codeBlock', attrs: { language: 'php' }, content: [text('a\nb')] },
    ), extra: true })).toEqual(doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('Judul')] },
      p(text('tautan', { type: 'link', attrs: { href: 'https://contoh.id/a' } })),
      { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [p(text('satu', { type: 'bold' }))] }] },
      { type: 'codeBlock', content: [text('a\nb')] },
    ))
  })

  it('refuses unknown nodes, marks, link schemes, and nodes where they do not belong', () => {
    const bad: Record<string, unknown> = {
      image: doc({ type: 'image', attrs: { src: 'x' } }), 'unknown mark': doc(p(text('x', { type: 'textStyle' }))), underline: doc(p(text('x', { type: 'underline' }))),
      script: doc(p(text('x', { type: 'link', attrs: { href: 'javascript:alert(1)' } }))), 'a relative link': doc(p(text('x', { type: 'link', attrs: { href: '/a' } }))),
      'text at the top': doc(text('x')), 'an item without a list': doc({ type: 'listItem', content: [p()] }), 'a paragraph in a paragraph': doc(p(p(text('x')))),
      'a prototype name': doc({ type: 'constructor' }), 'empty text': doc(p({ type: 'text', text: '' })), html: '<p>x</p>', nothing: null, list: [], 'no nodes': { type: 'doc', content: 'x' },
      'too deep': doc(Array.from({ length: 13 }).reduce<unknown>(inner => ({ type: 'blockquote', content: [inner] }), p())),
    }
    for (const [name, value] of Object.entries(bad)) expect([name, parseRichDoc(value)]).toEqual([name, null])
  })

  it('cleans text: no control characters, and line breaks only in code', () => {
    expect(parseRichDoc(doc(p(text('a\x00b\r\nc'), text('\x01'))))).toEqual(doc(p(text('ab c'))))
    expect(plainTextOfRich(doc(p(text('a')), { type: 'horizontalRule' }, { type: 'blockquote', content: [p(text('b'), { type: 'hardBreak' }, text('c'))] }) as RichDoc)).toBe('a\nb\nc')
  })

  it('takes web and mail addresses only, and hides square brackets in them', () => {
    expect([safeHref(' https://contoh.id/?a[]=1 '), safeHref('mailto:a@contoh.id'), safeHref('mailto:'), safeHref('data:text/html,x'), safeHref('ftp://contoh.id'), safeHref('contoh.id')])
      .toEqual(['https://contoh.id/?a%5B%5D=1', 'mailto:a@contoh.id', null, null, null, null])
  })
})

describe('WordPress blocks (TC-57)', () => {
  it.each(vectors.articles.documents)('$name', ({ doc, blocks }) => {
    expect(parseRichDoc(doc)).toEqual(doc)
    expect(blocksOf(doc as RichDoc)).toBe(blocks)
  })
})
