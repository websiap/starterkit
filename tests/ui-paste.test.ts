import { describe, expect, it } from 'vitest'
import { guessMapping } from '@/ui/paste/mapping'
import { parsePaste, toTsv } from '@/ui/paste/parse'

describe('parsePaste', () => {
  it('splits tab-separated rows as copied from Excel (CRLF) and Google Sheets (LF)', () => {
    expect(parsePaste('Kode\tNama\r\n1-100\tKas\r\n')).toEqual([['Kode', 'Nama'], ['1-100', 'Kas']])
    expect(parsePaste('Kode\tNama\n1-100\tKas')).toEqual([['Kode', 'Nama'], ['1-100', 'Kas']])
  })

  it('reads quoted cells with tabs, newlines, and doubled quotes', () => {
    const excel = 'Nama\tAlamat\r\nToko "A"\t"Jl. Merdeka 1\nJakarta"\r\nB\t"Kata ""halo"""\r\n'
    expect(parsePaste(excel)).toEqual([['Nama', 'Alamat'], ['Toko "A"', 'Jl. Merdeka 1\nJakarta'], ['B', 'Kata "halo"']])
    expect(parsePaste('"a\tb"\tc')).toEqual([['a\tb', 'c']])
  })

  it('keeps empty cells, including trailing ones, and drops trailing empty rows', () => {
    expect(parsePaste('a\t\tc\nd\t\t\n\n\n')).toEqual([['a', '', 'c'], ['d', '', '']])
    expect(parsePaste('\n\n')).toEqual([])
    expect(parsePaste('')).toEqual([])
  })

  it('keeps a single column as one cell per row, commas included', () => {
    expect(parsePaste('1.234,5\n2.000,75\n')).toEqual([['1.234,5'], ['2.000,75']])
    expect(parsePaste('Jl. Merdeka, No 1')).toEqual([['Jl. Merdeka, No 1']])
  })

  it('reads semicolon CSV (Indonesian Excel exports) when there is no tab and every line has a semicolon', () => {
    expect(parsePaste('kode;nama;saldo\n1-100;"Kas; kecil";1.000,5\n')).toEqual([['kode', 'nama', 'saldo'], ['1-100', 'Kas; kecil', '1.000,5']])
    expect(parsePaste('a;b\nc')).toEqual([['a;b'], ['c']])
  })

  it('trims spaces around cells but not inside them', () => {
    expect(parsePaste(' a \t b c \n')).toEqual([['a', 'b c']])
  })
})

describe('toTsv', () => {
  it('writes rows that paste back into a sheet and parse to the same cells', () => {
    const rows = [['Nama', 'Catatan'], ['Toko "A"', 'baris 1\nbaris 2'], ['x\ty', ''], ['1.234', '-5']]
    const text = toTsv(rows)
    expect(text).toBe('Nama\tCatatan\r\n"Toko ""A"""\t"baris 1\nbaris 2"\r\n"x\ty"\t\r\n1.234\t-5')
    expect(parsePaste(text)).toEqual(rows)
  })
})

describe('guessMapping', () => {
  const fields = [
    { id: 'code', label: 'Kode', aliases: ['kode akun', 'code'] },
    { id: 'name', label: 'Nama', aliases: ['nama akun', 'name'] },
    { id: 'parent', label: 'Kode induk', aliases: ['induk', 'parent'] },
  ]

  it('matches headers by label, id, or alias, ignoring case, spaces, and punctuation', () => {
    expect(guessMapping(fields, ['NAMA AKUN', 'Kode-Akun', 'Saldo'])).toEqual({ code: 1, name: 0, parent: null })
    expect(guessMapping(fields, ['code', 'name', 'Parent'])).toEqual({ code: 0, name: 1, parent: 2 })
  })

  it('uses each column once', () => {
    expect(guessMapping([{ id: 'a', label: 'Nama' }, { id: 'b', label: 'Nama' }], ['Nama'])).toEqual({ a: 0, b: null })
  })
})
