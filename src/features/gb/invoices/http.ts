import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { INVOICE_ID, INVOICE_RULES } from './contract'

export const invoiceParam = (c: Context<Env>, name = 'invoice') => {
  const id = c.req.param(name) ?? ''
  return INVOICE_ID.test(id) ? id : null
}
export const invoiceMissing = (c: Context<Env>) => c.json({ error: 'Tagihan tidak ditemukan.' }, 404)

/** Dashboard wording for the same validation and business codes the external API answers. */
export const INVOICE_MESSAGES: Record<string, string> = {
  invalid_json: 'Data tagihan tidak valid.',
  amount_required: 'Isi nominal dalam rupiah, tanpa koma.',
  invalid_label: 'Label tidak valid.',
  label_too_long: `Label maksimal ${INVOICE_RULES.labelMax} karakter.`,
  invalid_amount: `Nominal minimal Rp${INVOICE_RULES.minAmount.toLocaleString('id-ID')}.`,
  gobiz_offline: 'GoBiz belum tersambung atau sesinya berakhir. Sambungkan di tab Outlet & QRIS.',
  duplicate_pending: 'Semua kode unik untuk nominal ini sedang dipakai tagihan lain. Coba lagi sebentar, atau ubah nominalnya.',
  merchant_inactive: 'Merchant nonaktif. Aktifkan dulu di tab Umum.',
}
