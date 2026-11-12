const enc = new TextEncoder();
export const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export function constantTimeEqual(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % Math.max(b.length, 1));
  return diff === 0;
}

export async function sha256(s: string) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

/** MD5 is what Duitku signs with; Workers' WebCrypto supports it for digest. */
export async function md5(s: string) {
  // Bun (tests) has no WebCrypto MD5.
  const bun = (globalThis as { Bun?: { CryptoHasher: new (a: string) => { update(s: string): { digest(f: 'hex'): string } } } }).Bun;
  if (bun) return new bun.CryptoHasher('md5').update(s).digest('hex');
  return hex(await crypto.subtle.digest('MD5', enc.encode(s)));
}

