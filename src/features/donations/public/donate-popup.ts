// The donation form's popup (INVENTORY 2.24; PLAN phase 8 item 3). With the popup call to action, the page's donate
// button lifts the *same* donate box into an overlay instead of linking to an anchor: the box is moved, never copied, so
// the form keeps one set of ids and one script, and a donor who submits inside the popup stays where they were.
// Escape closes it, the focus returns to the button that opened it, and the page behind does not scroll.
const opener = document.getElementById('donate-open')
const popup = document.getElementById('donate-popup')
const aside = document.getElementById('donate') as HTMLElement | null
const body = popup?.querySelector<HTMLElement>('.donate-popup-body')
const closeButton = document.getElementById('donate-close')

if (opener && popup && aside && body) {
  // A comment marks where the box came from, so closing the popup puts it back exactly where it was.
  const home = document.createComment('donate-aside')
  aside.parentNode?.insertBefore(home, aside)

  const open = () => {
    body.appendChild(aside)
    popup.hidden = false
    document.body.classList.add('donate-is-open')
    opener.setAttribute('aria-expanded', 'true')
    ;(popup.querySelector<HTMLElement>('input, button, select') ?? closeButton)?.focus()
  }

  const close = () => {
    if (popup.hidden) return
    home.parentNode?.insertBefore(aside, home)
    popup.hidden = true
    document.body.classList.remove('donate-is-open')
    opener.setAttribute('aria-expanded', 'false')
    opener.focus()
  }

  opener.addEventListener('click', open)
  closeButton?.addEventListener('click', close)
  popup.addEventListener('click', event => { if (event.target === popup) close() })
  document.addEventListener('keydown', event => { if (event.key === 'Escape') close() })
  // Opening the overlay from a link of the page itself (the invoice's "Ubah nominal", a hero button) uses the same path.
  document.addEventListener('click', event => {
    const link = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a[href="#donate"]')
    if (!link) return
    event.preventDefault()
    open()
  })
}

export {}
