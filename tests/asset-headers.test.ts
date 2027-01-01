import { describe, expect, it } from 'vitest'
import { ASSET_HEADERS, mergeHeaders } from '../scripts/lib/asset-headers'

describe('mergeHeaders', () => {
  it('returns the starter rule when there is no project file', () => {
    expect(mergeHeaders(null)).toBe(ASSET_HEADERS)
    expect(mergeHeaders('')).toBe(ASSET_HEADERS)
  })

  it('keeps the project file verbatim first, followed by a blank line and the starter rule', () => {
    const project = '/api/v1/*\n  Access-Control-Allow-Origin: *\n'
    expect(mergeHeaders(project)).toBe(`${project}\n${ASSET_HEADERS}`)
  })

  it('separates a project file that has no final newline', () => {
    const project = '/data/*\n  Cache-Control: public, max-age=3600'
    expect(mergeHeaders(project)).toBe(`${project}\n\n${ASSET_HEADERS}`)
  })
})
