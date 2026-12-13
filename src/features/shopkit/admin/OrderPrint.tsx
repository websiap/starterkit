/** @jsxImportSource react */
// Printing from the SPA: open the print page (routes/public/admin/order/print.tsx) and set the print marks. The window
// opens inside the click, so browsers do not block it; the marks follow.
import { ChevronDown, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { PRINT_LABELS, type PrintKind } from '@/features/shopkit/order'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { request } from '@/ui/shared'

export const KINDS: PrintKind[] = ['invoice', 'slip', 'thermal']

export function printOrders(numbers: string[], kind: PrintKind) {
  const query = new URLSearchParams({ type: kind, auto: '1' })
  for (const n of numbers) query.append('n', n)
  window.open(`/admin/order/print?${query}`, '_blank', 'noopener')
  void request('/api/admin/shopkit/orders/print-marks', 'POST', { numbers, kind, printed: true })
    .catch((failure: unknown) => toast.error(failure instanceof Error ? failure.message : 'Gagal menandai sudah print.'))
}

export function PrintMenu({ numbers, size = 'sm', variant = 'outline', label = 'Print' }: { numbers: string[]; size?: 'sm' | 'default'; variant?: 'outline' | 'secondary'; label?: string }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button size={size} variant={variant}><Printer />{label}<ChevronDown /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      {KINDS.map((kind) => <DropdownMenuItem key={kind} onSelect={() => printOrders(numbers, kind)}>{PRINT_LABELS[kind]}</DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>
}
