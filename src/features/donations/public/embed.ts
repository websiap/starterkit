// The embed fragments' height report (PLAN phase 8 item 2). An iframe cannot size itself, so each fragment measures
// its own document and posts the height to its host. Outbound only: there is deliberately no `message` listener in an
// embed, so no origin can send it instructions. The snippet's loader (the host side) checks `event.origin`.
const FRAME = 'donations:embed-height'

const send = () => {
  const height = Math.ceil(document.documentElement.getBoundingClientRect().height)
  if (height > 0) window.parent.postMessage({ type: FRAME, height }, '*')
}

send()
window.addEventListener('load', send)
// Content that changes after load (an expanded row, an image, a form state) resizes the document too.
if ('ResizeObserver' in window) new ResizeObserver(send).observe(document.documentElement)
window.addEventListener('click', () => setTimeout(send, 0))
