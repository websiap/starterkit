import { describe, expect, it } from 'vitest'
import { batchesOf, readImportFile } from './import-file'

const head = '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n'

describe('a browser bookmark file', () => {
  it('reads links with their folders, tags, notes, and dates', () => {
    const file = readImportFile(`${head}<DL><p>
      <DT><A HREF="https://top.test/?a=1&amp;b=2" ADD_DATE="1700000000" ICON="data:image/png;base64,AA>BB==">Top &amp; &#39;more&#39;</A>
      <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Bar</H3>
      <DL><p>
        <DT><A HREF="https://bar.test/" TAGS="kopi, susu,," ADD_DATE="1700000000000">In <b>bar</b></A>
        <DD>A note
        <DT><H3>Inner</H3>
        <DD>About the folder
        <DL><p><DT><A HREF='https://inner.test/' add_date="soon">Inner</A></DL><p>
        <DT><A HREF="https://back.test/">Back</A>
      </DL><p>
      <DT><H3></H3>
      <DT><A HREF="https://last.test/">Last</A>
      <DT><A>Nothing</A>
    </DL><p>`)
    expect(file.lists).toEqual([{ ref: '0', parentRef: null, name: 'Bar' }, { ref: '1', parentRef: '0', name: 'Inner' }, { ref: '2', parentRef: null, name: 'Tanpa nama' }])
    const at = '2023-11-14T22:13:20.000Z'
    expect(file.bookmarks.map(({ url, title, tags, note, createdAt, lists }) => ({ url, title, tags, note, createdAt, lists }))).toEqual([
      { url: 'https://top.test/?a=1&b=2', title: "Top & 'more'", tags: [], createdAt: at, lists: [] },
      { url: 'https://bar.test/', title: 'In bar', tags: ['kopi', 'susu'], note: 'A note', createdAt: at, lists: ['0'] },
      { url: 'https://inner.test/', title: 'Inner', tags: [], createdAt: undefined, lists: ['1'] },
      { url: 'https://back.test/', title: 'Back', tags: [], createdAt: undefined, lists: ['0'] },
      { url: 'https://last.test/', title: 'Last', tags: [], createdAt: undefined, lists: [] },
    ])
  })

  it('makes one bookmark of an address that is there more than once', () => {
    const file = readImportFile(`${head}<DL><DT><H3>A</H3><DL><DT><A HREF="https://x.test" TAGS="a" ADD_DATE="1700000000">X</A></DL>
      <DT><H3>B</H3><DL><DT><A HREF="https://x.test/" TAGS="b,a" ADD_DATE="1600000000">Other</A><DD>Note</DL></DL>`)
    expect(file.bookmarks).toEqual([{ type: 'link', url: 'https://x.test', title: 'X', tags: ['a', 'b'], note: 'Note', archived: false, createdAt: '2020-09-13T12:26:40.000Z', lists: ['0', '1'] }])
  })
})

describe('a Karakeep export', () => {
  it('reads links, notes, and lists, and counts what it does not hold', () => {
    const shared = { createdAt: 1700000000, tags: ['kopi'], note: null, archived: false }
    const file = readImportFile(JSON.stringify({
      bookmarks: [
        { ...shared, title: 'A', content: { type: 'link', url: 'https://a.test' }, lists: ['in', 'gone'], archived: true, note: 'mine' },
        { ...shared, title: null, content: { type: 'text', text: 'Hello' } },
        { ...shared, title: 'Photo', content: null },
        'junk',
      ],
      lists: [
        { id: 'in', name: 'Inner', description: 'd', icon: '☕', type: 'manual', query: null, parentId: 'out' },
        { id: 'out', name: 'Outer', description: null, icon: '📁', type: 'manual', query: null, parentId: null },
        { id: 'smart', name: 'Fav', description: null, icon: '⭐', type: 'smart', query: 'is:fav', parentId: null },
      ],
    }))
    expect(file).toEqual({
      files: 1,
      lists: [
        { ref: '0', parentRef: '1', name: 'Inner', icon: '☕', description: 'd', query: undefined },
        { ref: '1', parentRef: null, name: 'Outer', icon: '📁', description: undefined, query: undefined },
        { ref: '2', parentRef: null, name: 'Fav', icon: '⭐', description: undefined, query: 'is:fav' },
      ],
      bookmarks: [
        { type: 'link', url: 'https://a.test', title: 'A', note: 'mine', archived: true, tags: ['kopi'], lists: ['0'], createdAt: '2023-11-14T22:13:20.000Z' },
        { type: 'text', text: 'Hello', title: '', note: undefined, archived: false, tags: ['kopi'], lists: [], createdAt: '2023-11-14T22:13:20.000Z' },
      ],
    })
    expect(readImportFile('{"bookmarks":[]}')).toEqual({ lists: [], bookmarks: [], files: 0 })
  })
})

it('refuses other files with a message', () => {
  for (const [text, message] of [['', /bukan ekspor/], ['a,b,c', /bukan ekspor/], ['{"a":1}', /bukan ekspor/], ['{"bookmarks":[', /rusak/], ['<html><body>Hi', /bukan ekspor/]] as const) {
    expect(() => readImportFile(text)).toThrow(message)
  }
})

it('cuts the bookmarks into pieces by number and by size', () => {
  const { batches, tooLarge } = batchesOf([...Array.from({ length: 150 }, () => ({ text: 'x' })), { text: 'é'.repeat(250_000) }, { text: 'y'.repeat(300_000) }, { text: 'z'.repeat(300_000) }])
  expect(tooLarge).toEqual([150])
  expect(batches.map(batch => batch.length)).toEqual([100, 51, 1])
  expect(batches[1]!.at(-1)!.index).toBe(151)
  expect(batchesOf([])).toEqual({ batches: [], tooLarge: [] })
})
