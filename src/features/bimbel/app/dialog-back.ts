// The browser's Back button closes an open dialog or sheet instead of leaving the page.
//
// The starter's dialogs open from React state, not from the address, so Back used to go straight to the previous page.
// While any dialog is open this keeps one extra history entry on top (same address, marked in `history.state`): Back
// removes that entry and the dialog is closed with an Escape key press, which the dialog library already handles for the
// topmost layer. When a dialog closes by itself (Esc, a button, a saved form) the extra entry is taken off again.
// It watches the page for dialogs, so it covers the starter's dialogs without editing them.

const OPEN = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'
const MARK = 'bimbelDialog'

let installed = false
/** An extra entry is on top of the history because a dialog is open. */
let pushed = false
/** The address that entry was pushed at: if the page moved on since, the entry is left alone. */
let pushedAt = ''
/** `history.back()` calls of our own whose popstate must be ignored. */
let ours = 0

/**
 * A dialog that needs its own history entry. A drawer kept in the address (`?view=<id>`, see DetailDrawer) is closed by
 * Back already, so it is left alone: a second entry on top of it would make Back close nothing.
 */
const dialogOpen = () => document.querySelector(OPEN) !== null && !new URLSearchParams(location.search).has('view')

function sync() {
  const open = dialogOpen()
  if (open && !pushed) {
    history.pushState({ ...(history.state ?? {}), [MARK]: true }, '')
    pushed = true; pushedAt = location.href
  } else if (!open && pushed) {
    pushed = false
    // Only take the entry off while it is still the current one (a page change in between has moved on).
    if (location.href === pushedAt && history.state?.[MARK]) { ours++; history.back() }
  }
}

export function installDialogBack() {
  if (installed || typeof window === 'undefined') return
  installed = true
  new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state'] })
  window.addEventListener('popstate', () => {
    if (ours > 0) { ours--; return }
    if (!pushed) return
    // Back was pressed with a dialog open: the extra entry is gone, so close the dialog (the topmost one).
    pushed = false
    ;(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
  })
}
