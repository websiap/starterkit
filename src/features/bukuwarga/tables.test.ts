import { describe, expect, it } from 'vitest'
import cashSource from './app/Cash.tsx?raw'
import paymentsSource from './app/Payments.tsx?raw'
import proofsSource from './app/Proofs.tsx?raw'
import housesSource from './app/Houses.tsx?raw'
import lettersSource from './app/Letters.tsx?raw'
import historySource from './app/History.tsx?raw'
import { CHANGES, SEES } from './contract'

const TABLES = [
  { name: 'Cash', source: cashSource, headers: ['Tanggal', 'Jumlah', 'Kategori', 'Catatan', 'Dicatat oleh'] },
  { name: 'Payments', source: paymentsSource, headers: ['Tanggal', 'Rumah', 'Jumlah', 'Untuk', 'Cara bayar'] },
  { name: 'Proofs', source: proofsSource, headers: ['Dikirim', 'Rumah', 'Jumlah', 'Status', 'Diperiksa oleh'] },
  { name: 'Houses', source: housesSource, headers: ['Nomor', 'Kepala rumah', 'RT', 'WhatsApp', 'Status'] },
  { name: 'Letters', source: lettersSource, headers: ['Diajukan', 'Untuk', 'Keperluan', 'Status'] },
  { name: 'History', source: historySource, headers: ['Waktu', 'Perubahan', 'Sebelum', 'Sesudah', 'Oleh'] },
]

describe('bukuwarga DataTable mobile cards', () => {
  it('enables mobileCards on every DataTable list page', () => {
    for (const table of TABLES) {
      expect(table.source, `${table.name} should opt in to mobileCards`).toMatch(/<DataTable[^>]*\bmobileCards\b/)
    }
  })

  it('uses plain string headers (or explicit cardLabel) and hides no columns on mobile', () => {
    for (const table of TABLES) {
      for (const header of table.headers) {
        expect(table.source, `${table.name} header "${header}"`).toContain(`header: '${header}'`)
      }
      expect(table.source, `${table.name} should not omit columns with cardHidden`).not.toContain('cardHidden')
    }
  })

  it('wraps long names and details on phone cards instead of truncating them', () => {
    expect(paymentsSource).toContain('break-words text-xs text-muted-foreground sm:truncate')
    expect(housesSource).toContain('block break-words sm:truncate')
    expect(lettersSource).toContain('text-xs text-muted-foreground sm:line-clamp-2')
  })

  it('keeps role checks on table actions identical across desktop and mobile cards', () => {
    expect(cashSource).toContain('const edit = can(\'cash\')')
    expect(cashSource).toContain('hidden: !edit || row.voided || row.fromPayment')
    expect(lettersSource).toContain('const open = row.status === \'diajukan\' && can(\'decideLetters\')')
    expect(lettersSource).toContain('hidden: !open')
    expect(SEES.pengawas).not.toContain('letters')
    expect(CHANGES.pengawas).toEqual([])
  })
})
