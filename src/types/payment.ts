export interface PaymentStatusResponse {
  id?: string;
  datetime?: string;
  amount?: string;
  reference?: string;
  status?: "pending" | "paid" | "expired" | "failed" | "cancelled" | "error" | "not_found";
  notes?: string;
  link?: string;
  qrString?: string;
  flow?: "qris" | "pop" | "voucher";
  expiresAt?: string;
  paymentCode?: string;
  popScriptUrl?: string;
  message?: string;
}
