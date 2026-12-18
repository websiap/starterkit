// Calls a site's connector with a signed command. Runs in the Durable Object, so the private key never leaves it.
// Every failure becomes a sentence the site page can show (SPEC section 4: blocked by firewall, timeout, plugin not
// active, signature refused).
import { parseSiteAddress, SITE_MESSAGES } from './contract'
import { buildCommand, signCommand } from './protocol'

export type CallResult = { ok: true; body: Record<string, unknown> } | { ok: false; error: string }

/** Why a connector refused, by the `reason` it answers (wordpress/jagawp-connector/includes/protocol.php). */
const REFUSALS: Record<string, string> = {
  not_connected: 'Connector Jagawp di situs belum terhubung. Hubungkan ulang situs.',
  signature: 'Situs menolak tanda tangan perintah. Hubungkan ulang situs.',
  site: 'Connector di situs terhubung ke entri situs lain. Hubungkan ulang situs.',
  expired: 'Situs menolak perintah karena kedaluwarsa. Periksa jam server situs.',
  action: 'Connector Jagawp di situs terlalu lama untuk perintah ini. Perbarui connector-nya.',
  replay: 'Situs menolak perintah yang sudah pernah dipakai.',
  malformed: 'Situs menolak perintah yang tidak lengkap.',
}

/** Why an accepted command could not be done, by the `code` of a 422 answer (`jagawp_fail` in the connector). */
const FAILURES: Record<string, string> = {
  not_admin: SITE_MESSAGES.notAdmin,
}

export async function callSite(ajaxUrl: string, siteId: number, key: CryptoKey, action: string, args: Record<string, unknown> = {}, timeoutMs = 120_000): Promise<CallResult> {
  const url = parseSiteAddress(ajaxUrl)
  if (!url) return { ok: false, error: 'Alamat situs harus HTTPS dan bisa dibuka dari internet.' }
  url.searchParams.set('action', 'jagawp')
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'Jagawp/0.1 (+dashboard)' },
      body: new URLSearchParams(await signCommand(key, buildCommand(siteId, action, args))),
    })
  } catch (error) {
    const name = (error as { name?: string })?.name
    return { ok: false, error: name === 'TimeoutError' || name === 'AbortError'
      ? `Waktu habis: situs tidak menjawab dalam ${Math.round(timeoutMs / 1000)} detik.`
      : 'Situs tidak bisa dihubungi. Periksa alamat dan DNS-nya.' }
  }
  const text = await response.text().catch(() => '')
  let body: Record<string, unknown> | null = null
  try {
    const parsed = JSON.parse(text)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed
  } catch { /* not JSON: answered by something other than the connector */ }

  if (response.status === 200 && body?.ok === true) return { ok: true, body }
  if (response.status === 403 && body?.error === 'refused') return { ok: false, error: REFUSALS[String(body.reason)] ?? 'Situs menolak perintah.' }
  if (response.status === 422 && body?.error === 'failed') return { ok: false, error: FAILURES[String(body.code)] ?? 'Situs tidak bisa menjalankan perintah ini.' }
  if (response.status >= 300 && response.status < 400) return { ok: false, error: `Situs mengalihkan permintaan ke alamat lain (HTTP ${response.status}). Hubungkan ulang dari alamat yang benar.` }
  // admin-ajax.php answers "0" (HTTP 400) for an action nobody handles.
  if (response.status === 400 && text.trim() === '0') return { ok: false, error: 'Connector Jagawp tidak aktif di situs ini.' }
  if (response.status === 401 || response.status === 403 || response.status === 429) return { ok: false, error: `Diblokir firewall situs (HTTP ${response.status}).` }
  if (response.status >= 500) return { ok: false, error: `Situs mengalami galat (HTTP ${response.status}).` }
  return { ok: false, error: `Jawaban situs tidak dikenali (HTTP ${response.status}).` }
}
