// The campaign's share button (INVENTORY 2.23). Where the browser has a share sheet (most phones), "Bagikan" opens it
// with the campaign's short link instead of the menu. Otherwise the menu's links are plain anchors, and this only wires
// the copy button: copy the link, say so in the status line, and fall back to a prompt when the clipboard is
// unavailable (an old browser, an insecure origin). Nothing is sent anywhere.
const row = document.getElementById('campaign-share')
const button = row?.querySelector<HTMLButtonElement>('[data-share-copy]')
const note = row?.querySelector<HTMLElement>('[data-share-note]')
const path = row?.dataset.sharePath

const toggle = row?.querySelector<HTMLElement>('summary')
if (row instanceof HTMLDetailsElement && toggle && path && typeof navigator.share === 'function') {
  toggle.addEventListener('click', event => {
    event.preventDefault()
    // A cancelled share rejects; the menu is still there for the next press, so nothing more to do.
    navigator.share({ title: row.dataset.shareTitle ?? document.title, url: new URL(path, location.origin).toString() }).catch(() => {})
  })
}
// Closing the menu when the donor taps elsewhere, like any other popover.
document.addEventListener('click', event => {
  if (row instanceof HTMLDetailsElement && row.open && !row.contains(event.target as Node)) row.open = false
})

if (button && note && path) {
  button.addEventListener('click', async () => {
    const url = new URL(path, location.origin).toString()
    try {
      await navigator.clipboard.writeText(url)
      note.textContent = 'Tautan disalin.'
    } catch {
      window.prompt('Salin tautan kampanye:', url)
      note.textContent = ''
      return
    }
    window.setTimeout(() => { note.textContent = '' }, 3000)
  })
}

export {}
