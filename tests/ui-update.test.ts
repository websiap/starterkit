import { describe, expect, it } from 'vitest'
import { reloadOnNavigation, updateWatcher } from '@/ui/update'

describe('updateWatcher', () => {
  it('stays quiet while the server runs the same build', async () => {
    const watcher = updateWatcher('abc', async () => 'abc')
    await watcher.check()
    expect(watcher.ready()).toBe(false)
  })

  it('becomes ready once, and stops asking, when the server runs another build', async () => {
    let asked = 0
    let heard = 0
    const watcher = updateWatcher('abc', async () => { asked++; return 'def' })
    watcher.subscribe(() => heard++)
    await watcher.check()
    await watcher.check()
    expect(watcher.ready()).toBe(true)
    expect(asked).toBe(1)
    expect(heard).toBe(1)
  })

  it('ignores failures and unknown answers', async () => {
    const failing = updateWatcher('abc', async () => { throw new TypeError('offline') })
    await failing.check()
    expect(failing.ready()).toBe(false)
    const unknown = updateWatcher('abc', async () => null)
    await unknown.check()
    expect(unknown.ready()).toBe(false)
  })

  it('shares one request between overlapping checks', async () => {
    let asked = 0
    const watcher = updateWatcher('abc', async () => { asked++; return 'abc' })
    await Promise.all([watcher.check(), watcher.check()])
    expect(asked).toBe(1)
    await watcher.check()
    expect(asked).toBe(2)
  })

  it('can be marked ready without asking, and unsubscribes', () => {
    let heard = 0
    const watcher = updateWatcher('abc', async () => 'abc')
    const stop = watcher.subscribe(() => heard++)
    stop()
    watcher.markReady()
    expect(watcher.ready()).toBe(true)
    expect(heard).toBe(0)
  })
})

describe('reloadOnNavigation', () => {
  it('reloads on a page change only once an update is ready', () => {
    expect(reloadOnNavigation(false, '/app', '/app/notes')).toBe(false)
    expect(reloadOnNavigation(true, '/app', '/app/notes')).toBe(true)
    expect(reloadOnNavigation(true, '/app/notes', '/app/notes')).toBe(false)
  })
})
