/** The origin a script may sign in to: https, or plain http on this computer only. */
export function siteOf(url: string): { base: string; local: boolean } | { error: string } {
  if (!URL.canParse(url)) return { error: `Alamat tidak valid: ${url}` }
  const { protocol, hostname, origin, pathname, search, hash, username, password } = new URL(url)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  if (username || password || pathname !== '/' || search || hash) return { error: 'Tulis alamat situsnya saja, misalnya https://contoh.id.' }
  if (protocol !== 'https:' && !(protocol === 'http:' && local)) return { error: 'Alamat harus diawali https://. http:// hanya untuk komputer ini (localhost).' }
  return { base: origin, local }
}
