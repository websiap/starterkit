import { describe, expect, it } from 'vitest'
import { alreadyExists, bucketNames, ensureBuckets, isListed, r2NotEnabled, type Run } from '../scripts/r2'

/** A fake `wrangler`: answers by command, and records every call. */
function fake(answers: { list?: { out?: string; err?: string; code?: number }; create?: Record<string, { out?: string; err?: string; code?: number }> }) {
  const calls: string[][] = []
  const run: Run = async (args) => {
    calls.push(args)
    const answer = args[2] === 'list' ? answers.list : answers.create?.[args[3]!]
    return { out: answer?.out ?? '', err: answer?.err ?? '', code: answer?.code ?? 0 }
  }
  return { run, calls, logs: [] as string[] }
}
const run = async (answers: Parameters<typeof fake>[0], names = ['starter-files']) => {
  const f = fake(answers)
  const result = await ensureBuckets(names, f.run, (message) => f.logs.push(message)).then(() => null, (error: Error) => error.message)
  return { ...f, error: result }
}

describe('bucketNames', () => {
  it('reads the declared bucket names, once each', () => {
    expect(bucketNames({ r2_buckets: [{ bucket_name: 'a' }, { bucket_name: 'b' }, { bucket_name: 'a' }] })).toEqual(['a', 'b'])
    expect(bucketNames({ r2_buckets: [{ bucket_name: '' }, {}, { bucket_name: 5 }] })).toEqual([])
    expect(bucketNames({})).toEqual([])
  })
})

describe('isListed', () => {
  it('finds a whole bucket name in text or JSON, and not a longer or partial name', () => {
    expect(isListed('name:           starter-files\ncreation_date:  2026-11-08', 'starter-files')).toBe(true)
    expect(isListed('[{"name":"starter-files","creation_date":"x"}]', 'starter-files')).toBe(true)
    expect(isListed('starter-files', 'starter-files')).toBe(true)
    expect(isListed('name: starter-files-old', 'starter-files')).toBe(false)
    expect(isListed('name: my-starter-files', 'starter-files')).toBe(false)
    expect(isListed('', 'starter-files')).toBe(false)
    expect(isListed('name: a.b', 'a.b')).toBe(true)
    expect(isListed('name: axb', 'a.b')).toBe(false) // a dot in a name is a dot, not "any character"
  })
})

describe('error text', () => {
  it('recognizes the two failures that have their own message', () => {
    expect(alreadyExists('✘ [ERROR] The bucket you tried to create already exists, and you own it. [code: 10004]')).toBe(true)
    expect(alreadyExists('something else')).toBe(false)
    expect(r2NotEnabled('Please enable R2 through the Cloudflare Dashboard. [code: 10042]')).toBe(true)
    expect(r2NotEnabled('network down')).toBe(false)
  })
})

describe('ensureBuckets', () => {
  it('does nothing when no bucket is declared', async () => {
    const result = await run({}, [])
    expect(result.calls).toEqual([])
    expect(result.error).toBeNull()
  })

  it('makes no write when the bucket is already listed', async () => {
    const result = await run({ list: { out: 'name: starter-files\n' } })
    expect(result.calls).toEqual([['r2', 'bucket', 'list']])
    expect(result.logs).toEqual(['R2 bucket present: starter-files'])
    expect(result.error).toBeNull()
  })

  it('creates a bucket that is missing, and only that one', async () => {
    const result = await run({ list: { out: 'name: one\n' } }, ['one', 'two'])
    expect(result.calls).toEqual([['r2', 'bucket', 'list'], ['r2', 'bucket', 'create', 'two']])
    expect(result.logs).toEqual(['R2 bucket present: one', 'Creating R2 bucket "two"…', 'Created R2 bucket "two".'])
  })

  it('still tries to create when the listing fails for another reason, and accepts "already exists"', async () => {
    const result = await run({ list: { code: 1, err: 'timeout' }, create: { 'starter-files': { code: 1, err: 'The bucket you tried to create already exists, and you own it. [code: 10004]' } } })
    expect(result.calls.map((c) => c[2])).toEqual(['list', 'create'])
    expect(result.error).toBeNull()
    expect(result.logs.at(-1)).toBe('R2 bucket present: starter-files')
  })

  it('stops with a clear message when R2 is not enabled (at the listing or the creation)', async () => {
    const atList = await run({ list: { code: 1, err: 'Please enable R2 through the Cloudflare Dashboard. [code: 10042]' } })
    expect(atList.error).toMatch(/R2 is not enabled/)
    expect(atList.calls).toHaveLength(1)
    const atCreate = await run({ create: { 'starter-files': { code: 1, err: 'Please enable R2 through the Cloudflare Dashboard. [code: 10042]' } } })
    expect(atCreate.error).toMatch(/R2 is not enabled/)
  })

  it('stops with wrangler\'s own message for any other failure, and creates nothing more', async () => {
    const result = await run({ create: { one: { code: 1, err: 'Authentication error [code: 10000]' } } }, ['one', 'two'])
    expect(result.error).toMatch(/Could not create the R2 bucket "one"/)
    expect(result.error).toMatch(/Authentication error/)
    expect(result.error).toMatch(/wrangler login/)
    expect(result.calls.filter((c) => c[2] === 'create')).toHaveLength(1)
  })
})
