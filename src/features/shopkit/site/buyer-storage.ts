// Shared localStorage keys and helpers for checkout buyer details vs. signed-in customer sessions.
export const BUYER_KEY = 'shopkit.buyer'
export const SIGNED_IN_KEY = 'shopkit.signedIn'

export function clearBuyerStorage() {
  try {
    localStorage.removeItem(BUYER_KEY)
    localStorage.removeItem(SIGNED_IN_KEY)
  } catch { /* ignore storage errors */ }
}

export function markSignedIn() {
  try { localStorage.setItem(SIGNED_IN_KEY, '1') } catch { /* ignore storage errors */ }
}

export function clearSignedInFlag() {
  try { localStorage.removeItem(SIGNED_IN_KEY) } catch { /* ignore storage errors */ }
}

export function wasSignedIn(): boolean {
  try { return localStorage.getItem(SIGNED_IN_KEY) === '1' } catch { return false }
}
