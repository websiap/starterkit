import { describe, expect, it } from 'vitest'
import { guessMapping } from '@/ui/paste/mapping'
import { parsePaste } from '@/ui/paste/parse'
import { descriptionKey, parseMark, parseStatementAmount, parseStatementDate, readStatementRecord, STATEMENT_FIELDS, type StatementRecord } from './statement-paste'

const TODAY = '2026-02-10'
const empty: StatementRecord = { date: '', description: '', reference: '', credit: '', debit: '', amount: '', mark: '', balance: '' }
const read = (over: Partial<StatementRecord>, precision = 0) => readStatementRecord({ ...empty, ...over }, 0, { precision, today: TODAY })

/** Pastes `text` and maps it with the guessed columns, as the paste sheet does. */
function pasted(text: string) {
  const [header, ...rows] = parsePaste(text)
  const mapping = guessMapping(STATEMENT_FIELDS, header!)
  return rows.map((row) => Object.fromEntries(STATEMENT_FIELDS.map((field) => [field.id, mapping[field.id] == null ? '' : row[mapping[field.id]!] ?? ''])) as StatementRecord)
}

describe('parseStatementDate', () => {
  it('reads day-first numeric dates, ISO dates, and Indonesian or English month names', () => {
    for (const [text, date] of [
      ['31/01/2026', '2026-01-31'], ['31-01-2026', '2026-01-31'], ['31.01.2026', '2026-01-31'], ['5/2/26', '2026-02-05'], ['2026-01-31', '2026-01-31'], ['2026-01-31 14:02:11', '2026-01-31'],
      ['5 Jan 2026', '2026-01-05'], ['05 Januari 2026', '2026-01-05'], ['17-Agu-2025', '2025-08-17'], ['17 Agustus 2025', '2025-08-17'], ['1 Mei 2026', '2026-05-01'], ['3 Des 2025', '2025-12-03'], ['9 Okt 2025', '2025-10-09'], ['09/02/2026 08:15', '2026-02-09'],
    ]) expect(parseStatementDate(text!, TODAY), text).toBe(date)
  })

  it('gives a date without a year the current year, or last year when it would be in the future', () => {
    expect(parseStatementDate('31/01', TODAY)).toBe('2026-01-31')
    expect(parseStatementDate('28/12', TODAY)).toBe('2025-12-28')
  })

  it('refuses what is not a real date', () => {
    for (const text of ['31/02/2026', '2026-13-01', 'PEND', '', '12 Foo 2026', '01/31/2026']) expect(parseStatementDate(text, TODAY), text).toBeNull()
  })
})

describe('parseStatementAmount', () => {
  it('reads Indonesian and English separators and drops a zero decimal part', () => {
    for (const [text, value] of [['1.250.000', 1_250_000], ['1.250.000,00', 1_250_000], ['1,250,000.00', 1_250_000], ['1250000', 1_250_000], ['Rp 1.250.000', 1_250_000], ['IDR 75.000', 75_000], ['1.250', 1250], ['0', 0], ['', 0]] as const)
      expect(parseStatementAmount(text, 0)?.value, text).toBe(value)
  })

  it('keeps the decimals of a currency that has them', () => {
    expect(parseStatementAmount('1,250.75', 2)?.value).toBe(125_075)
    expect(parseStatementAmount('12,5', 2)?.value).toBe(1250)
    expect(parseStatementAmount('1.250,5', 0)).toBeNull()
  })

  it('reads the direction from a minus, parentheses, or a CR/DB mark', () => {
    expect(parseStatementAmount('-15.000', 0)).toEqual({ value: 15_000, mark: 'out' })
    expect(parseStatementAmount('(15.000)', 0)).toEqual({ value: 15_000, mark: 'out' })
    expect(parseStatementAmount('2,500,000.00 CR', 0)).toEqual({ value: 2_500_000, mark: 'in' })
    expect(parseStatementAmount('6.500,00 DB', 0)).toEqual({ value: 6500, mark: 'out' })
    expect(parseStatementAmount('6500D', 0)).toEqual({ value: 6500, mark: 'out' })
    expect(parseStatementAmount('+75.000', 0)).toEqual({ value: 75_000, mark: null })
  })

  it('refuses text that is not an amount', () => {
    for (const text of ['abc', '1.2.3', '12-3', 'CR']) expect(parseStatementAmount(text, 0), text).toBeNull()
  })

  it('reads CR/DB-like marks', () => {
    expect([parseMark('CR'), parseMark('k'), parseMark('Kredit'), parseMark('DB'), parseMark('D.'), parseMark('debet'), parseMark('x')]).toEqual(['in', 'in', 'in', 'out', 'out', 'out', null])
  })
})

describe('readStatementRecord', () => {
  it('makes credit money in and debit money out', () => {
    expect(read({ date: '02/01/2026', description: 'SETORAN TUNAI', credit: '5.000.000,00', balance: '5.000.000,00' })).toEqual({ line: { date: '2026-01-02', description: 'SETORAN TUNAI', reference: '', amount: 5_000_000, balance: 5_000_000 } })
    expect(read({ date: '03/01/2026', description: 'BIAYA ADM', debit: '6.500' })).toMatchObject({ line: { amount: -6500, balance: null } })
  })

  it('takes the sign of a single amount column from the cell or from the mark column', () => {
    expect(read({ date: '03/01/2026', description: 'A', amount: '-6.500' })).toMatchObject({ line: { amount: -6500 } })
    expect(read({ date: '03/01/2026', description: 'A', amount: '6.500', mark: 'DB' })).toMatchObject({ line: { amount: -6500 } })
    expect(read({ date: '03/01/2026', description: 'A', amount: '6.500', mark: 'CR' })).toMatchObject({ line: { amount: 6500 } })
    expect(read({ date: '03/01/2026', description: 'A', amount: '6.500' })).toMatchObject({ line: { amount: 6500 } })
    expect(read({ date: '03/01/2026', description: 'A', amount: '6.500', mark: '??' })).toEqual({ issues: [{ row: 0, field: 'mark', message: 'Bukan CR atau DB.' }] })
  })

  it('joins a description broken over lines, and names every problem', () => {
    expect(read({ date: '03/01/2026', description: 'TRSF E-BANKING DB\n 0301/FTSCY/WS95051\n  PT ABC', amount: '1' })).toMatchObject({ line: { description: 'TRSF E-BANKING DB 0301/FTSCY/WS95051 PT ABC' } })
    const result = read({ date: 'kemarin', credit: '10', debit: '5', balance: 'x' })
    expect('issues' in result && result.issues.map((issue) => issue.field)).toEqual(['date', 'description', 'credit', 'balance'])
    expect(read({ date: '03/01/2026', description: 'A' })).toEqual({ issues: [{ row: 0, field: 'amount', message: 'Jumlah kosong atau nol.' }] })
    expect(read({ date: '03/01/2026', description: 'A', amount: '5', credit: '5' })).toMatchObject({ issues: [{ field: 'amount' }] })
  })

  it('compares descriptions without case or spacing', () => {
    expect(descriptionKey('  Biaya   ADM ')).toBe(descriptionKey('biaya adm'))
  })
})

describe('bank layouts, from the paste to the lines', () => {
  const lines = (text: string) => pasted(text).map((record, row) => readStatementRecord(record, row, { precision: 0, today: TODAY })).map((result) => ('line' in result ? [result.line.date, result.line.amount, result.line.balance] : result.issues))

  it('reads a BCA-like layout: date without a year, one amount with CR/DB after it, and a running balance', () => {
    expect(lines('Tanggal\tKeterangan\tCabang\tJumlah\tSaldo\n02/01\tSETORAN TUNAI\t0123\t5,000,000.00 CR\t5,000,000.00\n05/01\tBIAYA ADM\t0000\t15,000.00 DB\t4,985,000.00'))
      .toEqual([['2026-01-02', 5_000_000, 5_000_000], ['2026-01-05', -15_000, 4_985_000]])
  })

  it('reads a Mandiri-like layout with separate debit and credit columns', () => {
    expect(lines('Tanggal\tKeterangan\tDebit\tKredit\tSaldo\n02/01/2026\tTRANSFER MASUK\t0,00\t2.500.000,00\t2.500.000,00\n03/01/2026\tPEMBELIAN PULSA\t100.000,00\t0,00\t2.400.000,00'))
      .toEqual([['2026-01-02', 2_500_000, 2_500_000], ['2026-01-03', -100_000, 2_400_000]])
  })

  it('reads a BRI-like layout (Tgl Transaksi, Uraian Transaksi, Debet, Kredit) and a signed single amount with a Mutasi header', () => {
    expect(lines('Tgl Transaksi\tUraian Transaksi\tTeller\tDebet\tKredit\tSaldo\n2026-01-02 09:12:01\tNBMB SETOR\t888\t\t1.000.000\t1.000.000')).toEqual([['2026-01-02', 1_000_000, 1_000_000]])
    expect(lines('Date\tDescription\tMutasi\n5 Jan 2026\tInterest\t1.234\n6 Jan 2026\tTax\t-247')).toEqual([['2026-01-05', 1234, null], ['2026-01-06', -247, null]])
  })

  it('reads a BNI-like layout with a separate D/K column', () => {
    expect(lines('Tanggal Transaksi\tUraian\tTipe\tNominal\tSaldo\n03/01/2026\tTRANSFER KE PT X\tD\t750.000,00\t1.250.000,00')).toEqual([['2026-01-03', -750_000, 1_250_000]])
  })
})
