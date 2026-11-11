import type { BillStatus, ItemStatus, ServiceMode, ServiceType } from '../../contract'

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = { DINE_IN: 'Makan di tempat', TAKEAWAY: 'Bawa pulang' }
export const SERVICE_MODE_LABELS: Record<ServiceMode, string> = { PREPAID: 'Bayar di muka', POSTPAID: 'Bayar setelah makan' }
export const BILL_STATUS_LABELS: Record<BillStatus, string> = { OPEN: 'Terbuka', PAID: 'Lunas', CANCELED: 'Dibatalkan' }
export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = { ADDED: 'Baru', SENT: 'Dikirim ke dapur', IN_PREP: 'Disiapkan', READY: 'Siap diantar', DELIVERED: 'Sudah diantar', CANCELED: 'Dibatalkan', VOID: 'Void' }
