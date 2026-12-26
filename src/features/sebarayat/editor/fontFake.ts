// For tests: a browser's FontFace, whose fonts load, fail, or never answer as the test says.
import { vi } from 'vitest'

type Answer = 'loads' | 'fails' | 'hangs'

/** `answers` goes by page and may be changed during a test; a page not in it loads. Returns the requests, by page. */
export function fakeFonts(answers: Record<number, Answer> = {}): number[] {
  const requests: number[] = []
  vi.stubGlobal('document', { fonts: { add: () => {} } })
  vi.stubGlobal('FontFace', class {
    page: number
    constructor(_family: string, source: string) { this.page = Number(/\/p(\d+)\.woff2/.exec(source)![1]) }
    async load() {
      requests.push(this.page)
      if (answers[this.page] === 'fails') throw new Error('network')
      if (answers[this.page] === 'hangs') await new Promise(() => {})
      return this
    }
  })
  return requests
}
