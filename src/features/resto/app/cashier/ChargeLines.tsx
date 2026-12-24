/** @jsxImportSource react */
import type { Charges } from '../../contract'
import { rupiah } from '../format'

const percent = (bps: number | undefined) => bps ? ` ${(bps / 100).toLocaleString('id-ID')}%` : ''

/**
 * What a total is made of: subtotal, discount, service, PB1, rounding. Nothing when the total is just the subtotal.
 * Pass `rates` only when they are the ones the amounts were computed with.
 */
export default function ChargeLines({ charges, rates, muted = 'text-muted-foreground', className = '' }: {
  charges: Charges; rates?: { serviceBps: number; taxBps: number }; muted?: string; className?: string
}) {
  const rows: [string, number][] = ([
    ['Diskon', -charges.discount], [`Layanan${percent(rates?.serviceBps)}`, charges.service], [`PB1${percent(rates?.taxBps)}`, charges.tax], ['Pembulatan', charges.rounding],
  ] as [string, number][]).filter(([, amount]) => amount !== 0)
  if (!rows.length) return null
  return <dl className={`space-y-0.5 text-sm ${muted} ${className}`}>
    {[['Subtotal', charges.subtotal] as [string, number], ...rows].map(([label, amount]) => <div key={label} className="flex justify-between gap-2">
      <dt>{label}</dt><dd className="tabular-nums">{rupiah(amount)}</dd>
    </div>)}
  </dl>
}
