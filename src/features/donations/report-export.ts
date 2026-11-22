// The XLSX export (PLAN phase 7 item 4, DESIGN §8): the browser reads the same scoped rows the report shows, one page
// at a time, and writes the file with `write-excel-file` (xlsx.ts, loaded from esm.sh only when someone exports). The
// writer escapes user text that a spreadsheet could read as a formula; phone numbers stay text cells; each money
// column is a spreadsheet number with its currency in a column of its own.
import type { ReportExportRow, ReportFilter } from './contract'
import { fromSqlMoney } from './money'
import { xlsxBlob, type XlsxColumn, type XlsxValue } from './xlsx'

const money = (row: ReportExportRow, value: string | null): XlsxValue => {
  const units = fromSqlMoney(value)
  return units === null ? null : { money: units, currency: row.currency }
}

/** The legacy 30-field coverage, with principal, unique code, fee and payable as separate columns. The fundraiser
 *  column waits for phase 6 (deferred by the user) and is not faked here. */
export const EXPORT_COLUMNS: XlsxColumn<ReportExportRow>[] = [
  { header: 'Invoice', width: 22, value: row => ({ text: row.invoice }) },
  { header: 'Kampanye', width: 32, value: row => ({ text: row.campaign }) },
  { header: 'Status', width: 12, value: row => ({ text: row.status }) },
  { header: 'Dibuat', width: 18, value: row => ({ date: new Date(row.createdAt) }) },
  { header: 'Dibayar', width: 18, value: row => row.paidAt === null ? null : ({ date: new Date(row.paidAt) }) },
  { header: 'Nama donatur', width: 28, value: row => ({ text: row.name }) },
  { header: 'Sapaan', width: 10, value: row => ({ text: row.salutation }) },
  { header: 'WhatsApp', width: 16, value: row => ({ text: row.whatsapp }) },
  { header: 'Email', width: 26, value: row => ({ text: row.email }) },
  { header: 'Anonim', width: 9, value: row => ({ text: row.anonim ? 'Ya' : 'Tidak' }) },
  { header: 'Doa', width: 32, value: row => ({ text: row.prayer }) },
  { header: 'Mata uang', width: 11, value: row => ({ text: row.currency }) },
  { header: 'Nominal pokok', width: 16, value: row => money(row, row.principal) },
  { header: 'Kode unik', width: 11, value: row => ({ count: Number(row.uniqueCode) }) },
  { header: 'Biaya', width: 12, value: row => money(row, row.fee) },
  { header: 'Total bayar', width: 16, value: row => money(row, row.payable) },
  { header: 'Metode', width: 16, value: row => ({ text: row.method }) },
  { header: 'Bank', width: 12, value: row => ({ text: row.bankLabel }) },
  { header: 'Nomor rekening', width: 20, value: row => ({ text: row.bankNumber }) },
  { header: 'Atas nama', width: 26, value: row => ({ text: row.bankHolder }) },
  { header: 'CS', width: 20, value: row => ({ text: row.assignedCs }) },
  { header: 'Kode rujukan', width: 16, value: row => ({ text: row.referralCode }) },
  { header: 'UTM sumber', width: 18, value: row => ({ text: row.utmSource }) },
  { header: 'UTM medium', width: 18, value: row => ({ text: row.utmMedium }) },
  { header: 'UTM kampanye', width: 22, value: row => ({ text: row.utmCampaign }) },
  { header: 'UTM istilah', width: 18, value: row => ({ text: row.utmTerm }) },
  { header: 'UTM konten', width: 18, value: row => ({ text: row.utmContent }) },
  { header: 'UTM id', width: 18, value: row => ({ text: row.utmId }) },
  { header: 'Perangkat', width: 12, value: row => ({ text: row.deviceKind }) },
  { header: 'Sistem perangkat', width: 16, value: row => ({ text: row.deviceOs }) },
]

const PAGE = 1000
/** Whole days as `YYYY-MM-DD` in WIB, as the report's filter builds them. */
const queryOf = (filter: ReportFilter, offset: number) => new URLSearchParams({
  from: filter.fromDay,
  to: filter.toDay,
  ...(filter.campaignId ? { kampanye: String(filter.campaignId) } : {}),
  ...(filter.csId ? { cs: String(filter.csId) } : {}),
  ...(filter.fundraiser ? { fundraiser: filter.fundraiser } : {}),
  ...(filter.paidOnly ? { status: 'paid' } : {}),
  offset: String(offset),
  limit: String(PAGE),
})

type Page = { total: number; rows: ReportExportRow[] }

/** Reads every page the filter matches, then writes the file in the browser. Returns the row count and the name of
 *  the downloaded file. */
export async function exportReport(filter: ReportFilter): Promise<{ rows: number; file: string }> {
  const all: ReportExportRow[] = []
  for (let offset = 0; ;) {
    const response = await fetch(`/api/operasional/laporan/ekspor?${queryOf(filter, offset)}`)
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { error?: string }
      throw new Error(body.error || 'Gagal membaca data ekspor.')
    }
    const page = await response.json() as Page
    all.push(...page.rows)
    offset += page.rows.length
    if (page.rows.length === 0 || offset >= page.total) break
  }
  const blob = await xlsxBlob(all, EXPORT_COLUMNS, 'Donasi')
  const file = `donasi-${filter.fromDay}-${filter.toDay}.xlsx`
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = file
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return { rows: all.length, file }
}
