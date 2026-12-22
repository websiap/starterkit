// Opening a page in a browser, for one a plain request cannot read (docs/keepit/SPEC.md, "Rendering fallback"). Off
// unless an admin turns it on. crawl.ts asks for it; jobs.ts runs it. Runs inside the Durable Object.
import { getSetting } from '@/features/settings/server'
import { HTML_MAX, publicUrl } from './page'

const TIMEOUT_MS = 30_000

const usedToday = (sql: SqlStorage, day: string) => sql.exec<{ used: number }>('SELECT used FROM kp_render_days WHERE day = ?', day).toArray()[0]?.used ?? 0
const today = () => new Date().toISOString().slice(0, 10)

/** Whether a page may be opened in a browser now: turned on, and today's limit is not reached. */
export const mayRender = (sql: SqlStorage) =>
  getSetting(sql, 'keepit.renderer') !== 'off' && usedToday(sql, today()) < getSetting(sql, 'keepit.rendersPerDay')

/** Counts one page of today. Before the browser is called: one that is stopped halfway has cost its time too. */
export function countRender(sql: SqlStorage) {
  const day = today()
  sql.exec('DELETE FROM kp_render_days WHERE day < ?', day)
  sql.exec('INSERT INTO kp_render_days (day, used) VALUES (?, 1) ON CONFLICT DO UPDATE SET used = used + 1', day)
}

/** The page as a browser shows it: its HTML and where it ended. Null when that did not work. Never throws. */
export async function renderPage(env: Cloudflare.Env, link: string): Promise<{ html: string; url: string } | null> {
  const url = publicUrl(link)
  if (!url) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), TIMEOUT_MS) })
  const read = async () => {
    const response = await env.BROWSER.quickAction('content', {
      url, gotoOptions: { waitUntil: 'networkidle2', timeout: 20_000 }, bestAttempt: true, rejectResourceTypes: ['image', 'media', 'font'],
    })
    if (!response.ok) {
      await response.body?.cancel()
      console.warn(`The browser did not open a page: ${response.status}`)
      return null
    }
    const { result, meta } = await response.json<BrowserRunContentSuccessResponse>()
    // A page that refuses the browser too, or is an error page.
    if (typeof result !== 'string' || !result || result.length > HTML_MAX || (meta?.status ?? 200) >= 400) return null
    return { html: result, url: publicUrl(meta?.finalUrl ?? url) ?? url }
  }
  try {
    return await Promise.race([read(), late])
  } catch (error) {
    console.error('Opening a page in the browser failed', error)
    return null
  } finally { clearTimeout(timer) }
}
