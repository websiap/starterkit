// A message that the next page shows, for an action that ends on another page (or reloads this one).
const KEY = 'uj-flash'
export const flash = (message: string) => { try { sessionStorage.setItem(KEY, message) } catch { /* storage blocked: the page changes without the message */ } }
export function takeFlash(): string | null {
  try { const message = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return message } catch { return null }
}
