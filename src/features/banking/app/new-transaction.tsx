/** @jsxImportSource react */
import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronDown, HandCoins, PiggyBank, Plus } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { KIND_LABELS, TRANSACTION_KINDS, type TransactionKind } from '../contract'

export const KIND_ICONS: Record<TransactionKind, typeof Plus> = {
  money_in: ArrowDownLeft,
  money_out: ArrowUpRight,
  transfer: ArrowLeftRight,
  owner_contribution: PiggyBank,
  owner_drawing: HandCoins,
}

const SHORTCUTS: Partial<Record<TransactionKind, string>> = { money_in: '⇧N', money_out: '⇧K', transfer: '⇧F' }

/** `?new=<kind>` opens the form of a new transaction of that kind on any banking page (the palette's shortcuts link to it). */
export function useNewTransaction() {
  const [params, setParams] = useSearchParams()
  const value = params.get('new')
  const kind = (TRANSACTION_KINDS as readonly string[]).includes(value ?? '') ? value as TransactionKind : null
  const open = useCallback((next: TransactionKind) => setParams((current) => { const copy = new URLSearchParams(current); copy.set('new', next); return copy }), [setParams])
  const close = useCallback(() => setParams((current) => { const copy = new URLSearchParams(current); copy.delete('new'); return copy }), [setParams])
  /** Closes the form and opens the saved transaction's drawer, in one change of the URL. */
  const saved = useCallback((id: number) => setParams((current) => { const copy = new URLSearchParams(current); copy.delete('new'); copy.set('view', String(id)); return copy }), [setParams])
  return { kind, open, close, saved }
}

/** "Transaksi baru" with the five kinds; the first three are the everyday ones. */
export function NewTransactionMenu({ onPick, size }: { onPick: (kind: TransactionKind) => void; size?: 'sm' }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button size={size}><Plus />Transaksi baru<ChevronDown /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      {TRANSACTION_KINDS.map((kind, index) => {
        const Icon = KIND_ICONS[kind]
        return <span key={kind}>
          {index === 3 && <DropdownMenuSeparator />}
          <DropdownMenuItem onSelect={() => onPick(kind)}><Icon />{KIND_LABELS[kind]}{SHORTCUTS[kind] && <DropdownMenuShortcut>{SHORTCUTS[kind]}</DropdownMenuShortcut>}</DropdownMenuItem>
        </span>
      })}
    </DropdownMenuContent>
  </DropdownMenu>
}
