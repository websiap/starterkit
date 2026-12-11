import { describe, expect, it } from 'vitest'
import { isStarterMain, remoteOf, starterRef } from '../scripts/lib/upstream'

describe('starterRef', () => {
  it('prefers the upstream remote of a project repository, fetched or not', () => {
    expect(starterRef(['origin', 'upstream'], true)).toBe('upstream/main')
    expect(starterRef(['upstream'], false)).toBe('upstream/main')
  })
  it('uses origin/main on a branch of the starter repository, and main without a remote', () => {
    expect(starterRef(['origin', 'fork'], true)).toBe('origin/main')
    expect(starterRef([], false)).toBe('main')
  })
})

describe('isStarterMain', () => {
  it('is the main branch of a repository without an upstream remote', () => {
    expect(isStarterMain('main', ['origin'])).toBe(true)
    expect(isStarterMain('main', ['origin', 'upstream'])).toBe(false)
    expect(isStarterMain('usecase/event', ['origin'])).toBe(false)
  })
})

describe('remoteOf', () => {
  it('names the remote of a remote-tracking ref, and nothing for a local branch', () => {
    expect(remoteOf('upstream/main', ['origin', 'upstream'])).toBe('upstream')
    expect(remoteOf('origin/main', ['origin'])).toBe('origin')
    expect(remoteOf('main', ['origin'])).toBeUndefined()
    expect(remoteOf('feat/x', ['origin'])).toBeUndefined()
  })
})
