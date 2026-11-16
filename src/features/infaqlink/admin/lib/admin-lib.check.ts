import assert from 'node:assert/strict'
import { csvCell, toCsv } from '@/features/infaqlink/csv'
import { activeFilterCount, parseTxQuery, toTxFilter, txQueryString } from '@/features/infaqlink/filters'
import { dateTime, monthLabel, pct, rupiah } from '@/features/infaqlink/format'

assert.equal(rupiah(6043544), 'Rp6.043.544')
assert.equal(rupiah(null), '—')
assert.equal(pct(0.4555), '45,6%')
assert.equal(monthLabel('2026-10', true), 'Oktober 2026')
assert.equal(dateTime(Date.parse('2026-10-15T05:21:09Z')), '15 Okt 2026 12:21')
const q = parseTxQuery('status=paid&metode=qris,pop&dari=2026-10-01&sampai=2026-10-15&materi=ABC&min=5000&q=x&urut=nominal&hal=2&id=TX1')
assert.deepEqual(parseTxQuery(txQueryString(q).slice(1)), q)
assert.equal(txQueryString(parseTxQuery('')), '')
assert.deepEqual(parseTxQuery('status=paid,bogus&dari=kemarin&min=-5&hal=0').status, ['paid'])
assert.equal(parseTxQuery('hal=0').hal, 1)
const f = toTxFilter(parseTxQuery('dari=2026-10-15&sampai=2026-10-15&materi=-&hal=3'))
assert.equal(f.from, Date.parse('2026-10-15T00:00:00+07:00'))
assert.equal(f.to, Date.parse('2026-10-16T00:00:00+07:00'))
assert.equal(f.linkId, '')
assert.equal(f.offset, 50)
assert.equal(toTxFilter(parseTxQuery(''), { paged: false }).limit, undefined)
assert.equal(activeFilterCount(parseTxQuery('metode=qris&dari=2026-10-01&q=x')), 2)
assert.equal(csvCell('a,"b"'), '"a,""b"""')
assert.equal(csvCell('=HYPERLINK()'), "'=HYPERLINK()")
assert.equal(csvCell(-5), '-5')
assert.equal(csvCell('a;b'), '"a;b"')
assert.equal(toCsv([['id', 'ID'], ['amount', 'Nominal']] as const, [{ id: 'TX1', amount: 5000 }]), '\uFEFFID;Nominal\r\nTX1;5000\r\n')
