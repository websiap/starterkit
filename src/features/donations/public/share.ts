// The copy button of the campaign's share row (INVENTORY 2.23). The share links themselves are plain anchors, so this is
// the only part that needs JavaScript: copy the campaign's short link, say so in the status line, and fall back to a
// prompt when the clipboard is unavailable (an old browser, an insecure origin). Nothing is sent anywhere.
const row = document.getElementById('campaign-share')
const button = row?.querySelector<HTMLButtonElement>('[data-share-copy]')
const note = row?.querySelector<HTMLElement>('[data-share-note]')
const path = row?.dataset.sharePath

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
