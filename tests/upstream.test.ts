import { describe, expect, it } from 'vitest'
import { readWorker } from '../scripts/lib/project-identity'
import { isStarterMain, notStarterProblem, remoteOf, starterRef } from '../scripts/lib/upstream'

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
  it('is the main branch of the starter: Worker `starter` and no upstream remote', () => {
    expect(isStarterMain('main', ['origin'], 'starter')).toBe(true)
    expect(isStarterMain('usecase/event', ['origin'], 'event')).toBe(false)
  })
  it('is not a project repository, before init-project (upstream remote) or in a clone without upstream (own Worker)', () => {
    expect(isStarterMain('main', ['origin', 'upstream'], 'starter')).toBe(false)
    expect(isStarterMain('main', ['origin'], 'klinik')).toBe(false)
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

describe('notStarterProblem', () => {
  it('accepts a ref whose Worker is `starter`', () => {
    expect(notStarterProblem('upstream/main', 'starter')).toBeUndefined()
  })
  it('refuses the project itself, as origin/main is in a clone without upstream, and says how to add it', () => {
    const problem = notStarterProblem('origin/main', 'klinik')
    expect(problem).toContain('"klinik"')
    expect(problem).toContain('git remote add upstream https://github.com/websiap/starterkit.git')
    expect(notStarterProblem('main', undefined)).toContain('unknown')
  })
})

describe('readWorker', () => {
  it('reads the Worker name of a wrangler.jsonc, and nothing from text that is not one', () => {
    expect(readWorker('{\n  // comment\n  "name": "klinik"\n}')).toBe('klinik')
    expect(readWorker('not json')).toBeUndefined()
  })
})
