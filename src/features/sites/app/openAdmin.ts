import { toast } from 'sonner'
import type { LoginResult, Site } from '@/features/sites/contract'
import { request } from '@/ui/shared'

/**
 * WP Admin opens a tab at once, while the click still allows it, and points it at the one-time link when the
 * dashboard has it (valid 60 seconds). A browser that blocks the tab gets the link in the toast. With `post`, the
 * link lands on the editor of that post of the site.
 */
export async function openAdmin(site: Pick<Site, 'id' | 'name'>, post?: number) {
  const what = post === undefined ? 'WP Admin' : 'editor WordPress'
  const tab = window.open('', '_blank')
  if (tab) {
    tab.opener = null
    tab.document.title = 'WP Admin'
    tab.document.body.textContent = `Membuka ${what} ${site.name}…`
  }
  try {
    const { url } = await request<LoginResult>(`/api/sites/${site.id}/login`, 'POST', post === undefined ? undefined : { post })
    if (tab) tab.location.replace(url)
    else toast.info('Browser memblokir tab baru.', { duration: 60_000, action: { label: `Buka ${what}`, onClick: () => window.open(url, '_blank', 'noopener') } })
  } catch (error) {
    tab?.close()
    toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
  }
}
