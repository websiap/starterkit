// This project's own bindings, added to the Worker's environment type. All optional: the admin can set Duitku in
// Pengaturan Infaq instead, and BRAND seeds the brand at deploy (scripts/deploy).
declare namespace Cloudflare {
  interface Env {
    BRAND?: string
    DUITKU_MERCHANT_CODE?: string
    DUITKU_API_KEY?: string
    DUITKU_MODE?: string
    DUITKU_PAYMENT_METHOD?: string
  }
}
