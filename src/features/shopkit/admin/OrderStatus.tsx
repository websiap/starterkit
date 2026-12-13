/** @jsxImportSource react */
import { ADMIN_PAYMENT_LABELS, SHIPPING_STATUS_LABELS, type PaymentStatus, type ShippingStatus } from '@/features/shopkit/order'
import { cn } from '@/ui/utils'

const TONES = {
  wait: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  act: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  good: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  bad: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
  plain: 'bg-muted text-muted-foreground',
}
const PAYMENT_TONES: Record<PaymentStatus, keyof typeof TONES> = {
  unpaid: 'wait', awaiting_shipping_cost: 'act', confirmable: 'act', processing: 'wait', cod: 'plain', paid: 'good', failed: 'bad', rejected: 'bad',
  cancelled: 'bad', expired: 'bad', refund_requested: 'act', refunded: 'plain', refund_rejected: 'plain',
}
const SHIPPING_TONES: Record<ShippingStatus, keyof typeof TONES> = {
  unshipped: 'plain', packed: 'act', partial: 'act', shipped: 'good', delivered: 'good', none: 'plain', return_sent: 'wait', return_received: 'plain',
}

const pill = 'inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium'
export const PaymentBadge = ({ status }: { status: PaymentStatus }) => <span className={cn(pill, TONES[PAYMENT_TONES[status]])}>{ADMIN_PAYMENT_LABELS[status]}</span>
export const ShippingBadge = ({ status }: { status: ShippingStatus }) => <span className={cn(pill, TONES[SHIPPING_TONES[status]])}>{SHIPPING_STATUS_LABELS[status]}</span>
