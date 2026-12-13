// Pembayaran Online in the browser: Duitku's payment page for an order, and whether it was paid.
const post = async (number: string, body: Record<string, unknown>) => {
  const response = await fetch(`/api/shopkit/invoice/${encodeURIComponent(number)}/online`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const answer = await response.json().catch(() => ({})) as { url?: string; settled?: boolean; error?: string }
  if (!response.ok) throw new Error(answer.error ?? 'Pembayaran online sedang bermasalah. Coba lagi sebentar.')
  return answer
}
/** The address to send the buyer to. */
export const openPayment = async (number: string, secret: string) => (await post(number, { secret })).url!
/** Asks Duitku now; true once the order no longer waits for payment. */
export const checkPayment = async (number: string, secret: string) => (await post(number, { secret, check: true })).settled === true
