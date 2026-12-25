import { describe, expect, it } from 'vitest'
import { inLink } from '@/ui/components/sidebar'

// No DOM in workerd: an element here is its own selector and its ancestors'. The sheet itself is checked in a browser.
const element = (...path: string[]) => ({ closest: (selector: string) => path.includes(selector) ? {} : null }) as unknown as EventTarget

describe('inLink (a click that closes the phone sidebar or the "Lainnya" drawer)', () => {
  it('is true for a link and for the icon or label inside it', () => {
    expect(inLink(element('a[href]'))).toBe(true)
    expect(inLink(element('svg', 'a[href]', 'li'))).toBe(true)
  })

  it('is false for a button (the account menu, a workspace switcher) and for the space between entries', () => {
    expect(inLink(element('button', 'li'))).toBe(false)
    expect(inLink(element('div'))).toBe(false)
  })
})
