// The countdown of a running flash sale (SPEC 17): on the product page, which reloads at zero, and in the checkout
// (checkout.ts), which puts the selling price back itself. It follows the visitor's clock and never decides a price.
import { countdownText } from '../flash'

/** Counts down in `box` to its `data-ends`; `onZero` runs only when the end passes while the page is open. */
export function countdown(box: HTMLElement, onZero: () => void): () => void {
  const ends = Number(box.dataset.ends), text = box.querySelector('[data-left]')
  let open = Date.now() < ends
  const tick = () => {
    const left = ends - Date.now()
    if (text) text.textContent = left > 0 ? countdownText(left) : countdownText(0)
    if (left <= 0) { clearInterval(timer); if (open) { open = false; onZero() } }
  }
  const timer = setInterval(tick, 1000)
  tick()
  return () => clearInterval(timer)
}
