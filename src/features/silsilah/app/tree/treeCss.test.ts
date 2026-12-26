// tree.css is outside Tailwind's layers, so its rules beat every class of a page, whatever their order.
import { describe, expect, it } from 'vitest'
// Vitest empties each stylesheet its config does not include (`css.include`, a starter file that names only this path).
import css from './tree.css?as=src/ui/style.css?raw'

/** The unlayered rules of tree.css, also those inside @media. */
function unlayered(source: string) {
  const plain = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@layer[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, body]) =>
    selectors!.split(',').map((selector) => ({ selector: selector.trim(), properties: [...body!.matchAll(/(?:^|;)\s*([\w-]+)\s*:/g)].map((match) => match[1]!) })))
}

describe('tree.css beside the classes of a page', () => {
  const rules = unlayered(css)

  it('leaves the size of the frame to the page', () => {
    const frame = rules.filter(({ selector }) => /(^|[\s>+~])\.(silsilah-tree|canvas-frame)[^\s>+~]*$/.test(selector))
    expect(frame.map(({ selector }) => selector)).toEqual(expect.arrayContaining(['.silsilah-tree', '.canvas-frame']))
    expect(frame.flatMap(({ properties }) => properties).filter((name) => /^((min|max)-)?(height|width|block-size|inline-size)$|^flex/.test(name))).toEqual([])
  })

  it('does not redefine a class of Tailwind for the whole app', () => {
    expect(rules.filter(({ selector }) => /\.sr-only\b/.test(selector))).toEqual([])
  })
})
