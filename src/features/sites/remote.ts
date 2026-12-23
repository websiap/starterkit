// Calls a site's connector with a signed command. Runs in the Durable Object, so the private key never leaves it.
// Every failure becomes a sentence the site page can show (SPEC section 4: blocked by firewall, timeout, plugin not
// active, signature refused).
import { parseSiteAddress, SITE_MESSAGES } from './contract'
import { buildCommand, signCommand } from './protocol'

/**
 * `uncertain` marks a failure after which the command may still have run on the site (a timeout, a dropped connection,
 * a server error, an answer that is not the connector's): a change that ends so is `unknown` until a sync decides.
 */
export type CallResult = { ok: true; body: Record<string, unknown> } | { ok: false; error: string; uncertain?: true; /** The connector's own code for a failure it answered. */ code?: string }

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
  file_mods: SITE_MESSAGES.fileMods,
  no_package: SITE_MESSAGES.noPackage,
  no_update: SITE_MESSAGES.noUpdate,
  credentials: SITE_MESSAGES.credentials,
  checksum: SITE_MESSAGES.checksum,
  connector_folder: SITE_MESSAGES.connectorFolder,
  bad_command: REFUSALS.malformed,
  not_installed: SITE_MESSAGES.componentGone,
  connector_self: SITE_MESSAGES.connectorSelf,
  plugin_active: SITE_MESSAGES.pluginActive,
  active_theme: SITE_MESSAGES.activeTheme,
  parent_theme: SITE_MESSAGES.parentTheme,
  already_installed: SITE_MESSAGES.alreadyInstalled,
  not_found: SITE_MESSAGES.notOnWporg,
  not_wporg: SITE_MESSAGES.rollbackOrigin,
  folder_mismatch: SITE_MESSAGES.rollbackFolder,
  no_version: SITE_MESSAGES.noVersion,
  last_admin: SITE_MESSAGES.lastAdmin,
  user_exists: SITE_MESSAGES.userExists,
  email_exists: SITE_MESSAGES.emailExists,
  bad_login: SITE_MESSAGES.badLogin,
  bad_email: SITE_MESSAGES.badEmail,
  bad_role: SITE_MESSAGES.badRole,
  no_user: SITE_MESSAGES.noUser,
  no_reassign: SITE_MESSAGES.noReassign,
  no_post: SITE_MESSAGES.noPost,
  no_category: SITE_MESSAGES.noCategory,
  bad_slug: SITE_MESSAGES.badSlug,
  bad_time: SITE_MESSAGES.badPostTime,
  past_time: SITE_MESSAGES.pastPostTime,
  no_permission: SITE_MESSAGES.noPostPermission,
  bad_author: SITE_MESSAGES.badAuthor,
  bad_content: SITE_MESSAGES.badContent,
  bad_image: SITE_MESSAGES.badArticleImage,
  post_open: SITE_MESSAGES.articleOpen,
  busy: SITE_MESSAGES.articleBusy,
  restore_not_allowed: 'Situs menolak backup yang tidak ditandatanganinya. Kalau situs ini dipasang ulang dari nol, minta administrator WordPress menekan "Izinkan pemulihan selama 1 jam" di Pengaturan > Jagawp, lalu ulangi.',
}

/** Failures that carry WordPress's own words, after this lead. */
const WORDS: Record<string, string> = {
  update_failed: 'Pembaruan gagal di situs', manage_failed: 'Tindakan gagal di situs',
  // An article's image (includes/articles.php).
  image_fetch: 'Situs tidak bisa mengambil gambar dari dashboard, jadi tidak ada yang diterbitkan',
  // Backups (wordpress/jagawp-connector/includes/backup.php): the connector's words say what and where.
  backup_s3: 'Backup gagal', backup_space: 'Backup gagal', backup_read: 'Backup gagal', backup_db: 'Backup gagal', backup_state: 'Backup gagal', backup_changing: 'Backup gagal',
  // Restore (includes/restore.php).
  restore_s3: 'Pemulihan gagal', restore_space: 'Pemulihan gagal', restore_manifest: 'Pemulihan gagal', restore_address: 'Pemulihan gagal',
  restore_checksum: 'Pemulihan gagal', restore_db: 'Pemulihan gagal', restore_state: 'Pemulihan gagal',
}

/** The connector's 422 answer as a sentence. */
function failure(body: Record<string, unknown>): string {
  const message = typeof body.message === 'string' ? body.message.replace(/\s+/g, ' ').trim().slice(0, 500) : ''
  const lead = WORDS[String(body.code)]
  if (lead) return message ? `${lead}: ${message}` : `${lead}.`
  return FAILURES[String(body.code)] ?? 'Situs tidak bisa menjalankan perintah ini.'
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
    return { ok: false, uncertain: true, error: name === 'TimeoutError' || name === 'AbortError'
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
  if (response.status === 422 && body?.error === 'failed') return { ok: false, error: failure(body), code: String(body.code) }
  if (response.status >= 300 && response.status < 400) return { ok: false, error: `Situs mengalihkan permintaan ke alamat lain (HTTP ${response.status}). Hubungkan ulang dari alamat yang benar.` }
  // admin-ajax.php answers "0" (HTTP 400) for an action nobody handles.
  if (response.status === 400 && text.trim() === '0') return { ok: false, error: 'Connector Jagawp tidak aktif di situs ini.' }
  if (response.status === 401 || response.status === 403 || response.status === 429) return { ok: false, error: `Diblokir firewall situs (HTTP ${response.status}).` }
  if (response.status >= 500) return { ok: false, uncertain: true, error: `Situs mengalami galat (HTTP ${response.status}).` }
  return { ok: false, uncertain: true, error: `Jawaban situs tidak dikenali (HTTP ${response.status}).` }
}

/** How a home page looked: fine, or what was wrong with it ("menjawab HTTP 500"), and how long the answer took. */
export type HomeCheck = ({ ok: true } | { ok: false; problem: string }) & { ms: number }
const HOME_READ_BYTES = 256 * 1024
/** How much of a page is searched for an uptime keyword. */
const KEYWORD_READ_BYTES = 1024 * 1024

/**
 * Opens a site's home page as a visitor would (SPEC section 7): broken when it answers 5xx, cannot be reached, or shows
 * WordPress's critical error page (`wp_die`'s `wp-die-message`). A query string asks caches for a fresh page. Any other
 * answer (a redirect followed, a 403 from a firewall) counts as fine: only a change for the worse should stop updates.
 * The uptime check (SPEC section 9) also gives a `keyword` the page must contain (case ignored). A site in maintenance mode
 * (SPEC section 10) is fine: it says so in a header.
 */
export async function checkHome(homeUrl: string, { timeoutMs = 30_000, keyword = '' }: { timeoutMs?: number; keyword?: string } = {}): Promise<HomeCheck> {
  const started = Date.now()
  const done = (check: { ok: true } | { ok: false; problem: string }): HomeCheck => ({ ...check, ms: Date.now() - started })
  const url = parseSiteAddress(homeUrl)
  if (!url) return done({ ok: false, problem: 'tidak bisa dibuka' })
  url.searchParams.set('jagawp_check', String(Date.now()))
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'Jagawp/0.1 (+dashboard)', 'cache-control': 'no-cache' },
    })
    // Maintenance mode answers 503 on purpose (the connector's maintenance.php sets this header): the site is not down or broken.
    // Whatever else breaks it, a fatal error before the connector runs for one, answers without the header.
    if (response.headers.get('x-jagawp-maintenance') === '1') {
      await response.body?.cancel()
      return done({ ok: true })
    }
    if (response.status >= 500) {
      await response.body?.cancel()
      return done({ ok: false, problem: `menjawab HTTP ${response.status}` })
    }
    const page = await readStart(response, keyword ? KEYWORD_READ_BYTES : HOME_READ_BYTES)
    if (/class=["']wp-die-message/.test(page)) return done({ ok: false, problem: 'menampilkan galat kritis WordPress' })
    if (keyword && !page.toLowerCase().includes(keyword.toLowerCase())) return done({ ok: false, problem: `tidak memuat kata kunci "${keyword}"` })
    return done({ ok: true })
  } catch (error) {
    const name = (error as { name?: string })?.name
    return done({ ok: false, problem: name === 'TimeoutError' || name === 'AbortError' ? `tidak menjawab dalam ${Math.round(timeoutMs / 1000)} detik` : 'tidak bisa dibuka' })
  }
}

/** The first bytes of a page: WordPress's error page is short, and a large page is not it. */
async function readStart(response: Response, limit: number): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let read = 0
  while (read < limit) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    read += value.byteLength
    text += decoder.decode(value, { stream: true })
  }
  await reader.cancel()
  return text
}
