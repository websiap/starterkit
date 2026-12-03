// What the widget page hands its scripts (`#fw-data`). Shared by the page (Worker) and the boot script (browser).
export type WidgetData = {
  product: { id: number; slug: string; name: string; color: string; greeting: string; allowGuests: boolean; ssoLoginUrl: string; logo: string | null
    /** The assistant's name when the AI answers in this product, else null. */
    assistant: string | null }
  /** The product's widget domains: the boot script reads messages only from a parent page on one of them. */
  domains: string
  /** Public boards that take new posts ("Kirim masukan"). */
  boards: { id: number; name: string }[]
}
