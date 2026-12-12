import { describe, expect, it } from 'vitest'
import { parsePostalCodes, parseRegions, SourceError } from './parse'

// Shapes copied from cahyadsn's files (CRLF line ends, a BOM in the postal file, a header comment, DDL before data).
const REGIONS = [
  '/*',
  'filename : db/wilayah.sql',
  'note     : Data Kode Wilayah sesuai Kepmendagri No 300.2.2-2138 Tahun 2025',
  'last edit: 2026-02-13 16:45:21',
  'copyright (c) 2025 by cahya dsn; cahyadsn@gmail.com',
  '================================================================================*/',
  '--',
  '-- Table structure for table wilayah',
  'DROP TABLE IF EXISTS wilayah;',
  'CREATE TABLE IF NOT EXISTS wilayah (',
  '    kode varchar(13) NOT NULL,',
  '    nama varchar(100) NOT NULL,',
  '    PRIMARY KEY (kode)',
  ') ENGINE=MyISAM;',
  '',
  '-- Provinsi ACEH',
  'INSERT INTO wilayah (kode, nama)',
  'VALUES',
  "('11','Aceh'),",
  "('11.01.02.2018','Pasi Kuala Ba''u');",
  '',
  'INSERT INTO wilayah (kode, nama)',
  'VALUES',
  "('35','Jawa Timur'),",
  "('35.78','Kota Surabaya');",
  '',
].join('\r\n')

const POSTAL = '﻿' + [
  '/*',
  'purpose  : kodepos vd kode wilayah berdasarkan Keputusan Menteri Dalam Negeri Nomor 300.2.2-2138 tahun 2025',
  'last edit: 2025-06-30 10:32:27',
  '*/',
  'SET NAMES utf8mb4;',
  'INSERT INTO wilayah_kodepos(kode,kodepos)',
  'VALUES',
  "('11.01.01.2001', '23773'),",
  "('35.78.01.1001', '60221');",
  'COMMIT;',
].join('\r\n')

describe('parseRegions', () => {
  it('reads every tuple, undoubles quotes, and keeps the header', () => {
    const { meta, rows } = parseRegions(REGIONS)
    expect(rows).toEqual([
      ['11', 'Aceh'], ['11.01.02.2018', "Pasi Kuala Ba'u"], ['35', 'Jawa Timur'], ['35.78', 'Kota Surabaya'],
    ])
    expect(meta).toEqual({
      note: 'Data Kode Wilayah sesuai Kepmendagri No 300.2.2-2138 Tahun 2025',
      lastEdit: '2026-02-13 16:45:21',
    })
  })

  it('accepts LF line ends too', () => {
    expect(parseRegions(REGIONS.replaceAll('\r\n', '\n')).rows).toHaveLength(4)
  })

  it('refuses the postal file given as regions', () => {
    expect(() => parseRegions(POSTAL)).toThrow(SourceError)
    expect(() => parseRegions(POSTAL)).toThrow(/wilayah_kodepos/)
  })

  it('names the line of a broken tuple', () => {
    const broken = REGIONS.replace("('35','Jawa Timur'),", "('35','Jawa Timur),")
    expect(() => parseRegions(broken)).toThrow(/baris 24/)
  })

  it('refuses a tuple outside an INSERT', () => {
    const stray = REGIONS + "\r\n('36','Banten');"
    expect(() => parseRegions(stray)).toThrow(/baris 27/)
  })

  it('refuses a backslash escape, which the source never uses', () => {
    const escaped = REGIONS.replace("Ba''u", "Ba\\'u")
    expect(() => parseRegions(escaped)).toThrow(/baris 20/)
  })

  it('refuses an INSERT that never ends', () => {
    const open = REGIONS.replace("('35.78','Kota Surabaya');", "('35.78','Kota Surabaya'),")
    expect(() => parseRegions(open)).toThrow(/tidak selesai/)
  })

  it('refuses a file with no data', () => {
    expect(() => parseRegions('/* nothing */\r\n')).toThrow(/tidak berisi data/)
  })
})

describe('parsePostalCodes', () => {
  it('reads the postal file with its BOM, and takes `purpose` as the note', () => {
    const { meta, rows } = parsePostalCodes(POSTAL)
    expect(rows).toEqual([['11.01.01.2001', '23773'], ['35.78.01.1001', '60221']])
    expect(meta).toEqual({
      note: 'kodepos vd kode wilayah berdasarkan Keputusan Menteri Dalam Negeri Nomor 300.2.2-2138 tahun 2025',
      lastEdit: '2025-06-30 10:32:27',
    })
  })

  it('refuses the regions file given as postal codes', () => {
    expect(() => parsePostalCodes(REGIONS)).toThrow(/wilayah_kodepos/)
  })
})
