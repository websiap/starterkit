import { describe, expect, it } from 'vitest'
import students from './app/Students.tsx?raw'
import invoices from './app/Invoices.tsx?raw'
import cash from './app/Cash.tsx?raw'
import teachers from './app/Teachers.tsx?raw'
import audit from './app/Audit.tsx?raw'

describe('bimbel DataTable mobileCards', () => {
  it('enables mobileCards on all five DataTable views', () => {
    for (const [name, source] of [
      ['Students', students],
      ['Invoices', invoices],
      ['Cash', cash],
      ['Teachers', teachers],
      ['Audit', audit],
    ] as const) {
      expect(source, `${name} should opt in to DataTable mobileCards`).toContain('mobileCards')
    }
  })

  it('keeps role- and branch-dependent Cabang columns guarded in desktop and card layouts', () => {
    expect(students).toContain("pusat && !branchId ? [{ id: 'branch', header: 'Cabang'")
    expect(invoices).toContain('{!branchId && <div className="text-xs text-muted-foreground">{v.branchName}</div>}')
    expect(cash).toContain("...(!branchId ? [{ id: 'branch', header: 'Cabang'")
    const cardSection = cash.slice(cash.indexOf('mobileCards='), cash.indexOf('actions={e =>'))
    expect(cardSection).toContain('{!branchId && (')
    expect(cardSection).toContain('e.branchName')
    expect(cardSection).toContain('e.voided')
    expect(cardSection).toContain('dark:text-emerald-400')
    expect(cardSection).toContain('dark:text-red-400')
  })

  it('uses plain string headers on default-card tables so mobile labels stay readable', () => {
    for (const [name, source] of [
      ['Students', students],
      ['Invoices', invoices],
      ['Teachers', teachers],
      ['Audit', audit],
    ] as const) {
      const headers = [...source.matchAll(/header:\s*([^,\n]+)/g)].map((m) => m[1].trim())
      expect(headers.length, `${name} should have headers`).toBeGreaterThan(0)
      for (const h of headers) {
        expect(h, `${name} header ${h} should be a string literal`).toMatch(/^'[^']+'$/)
      }
    }
  })
})
