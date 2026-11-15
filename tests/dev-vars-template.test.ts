import { describe, expect, it } from 'vitest'
import template from '../.dev.vars.example?raw'
import wrangler from '../wrangler.jsonc?raw'
import { commentLines, generators, parseTemplate, testBindings } from '../scripts/lib/dev-vars-template'

const parse = (text: string) => parseTemplate(text)
const only = (text: string) => parse(text)[0]!

describe('parseTemplate: keys', () => {
  it('reads keys, empty values, default values, and an export prefix', () => {
    expect(parse('A=\nB=hello\nexport C= spaced \n').map(({ name, value }) => ({ name, value }))).toEqual([
      { name: 'A', value: '' }, { name: 'B', value: 'hello' }, { name: 'C', value: 'spaced' },
    ])
  })

  it('gives every key a default of no directive and a minimum of 1', () => {
    expect(only('A=')).toMatchObject({ name: 'A', generate: undefined, prompt: false, min: 1, comments: [] })
  })
})

describe('parseTemplate: comments', () => {
  it('keeps the comment lines directly above a key, as written', () => {
    expect(only('# one\n# two\nA=').comments).toEqual(['# one', '# two'])
  })

  it('ends a comment block at a blank line', () => {
    const [a, b] = parse('# header\n\n# for b\nB=\n').concat()
    expect(a!.comments).toEqual(['# for b'])
    expect(b).toBeUndefined()
  })

  it('does not carry comments from one key to the next', () => {
    const [a, b] = parse('# for a\nA=\nB=\n')
    expect(a!.comments).toEqual(['# for a'])
    expect(b!.comments).toEqual([])
  })

  it('leaves directive lines out of the comments', () => {
    expect(only('# note\n# @generate hex32\n# @min 5\nA=').comments).toEqual(['# note'])
  })

  it('commentLines strips the leading marker', () => {
    expect(commentLines(only('# one\n#two\n#   three\nA='))).toEqual(['one', 'two', 'three'])
  })
})

describe('parseTemplate: directives', () => {
  it('@generate defaults to hex32', () => {
    const entry = only('# @generate\nA=')
    expect(entry.generate).toMatchObject({ ci: false, generator: { name: 'hex32', length: 64 } })
  })

  it('@generate takes a generator name and an optional ci flag', () => {
    expect(only('# @generate hex32\nA=').generate?.ci).toBe(false)
    expect(only('# @generate hex32 ci\nA=').generate).toMatchObject({ ci: true, generator: { name: 'hex32' } })
    expect(only('# @generate ci\nA=').generate).toMatchObject({ ci: true, generator: { name: 'hex32' } })
  })

  it('@prompt marks a key to ask for', () => {
    expect(only('# @prompt\nA=')).toMatchObject({ prompt: true, generate: undefined })
  })

  it('@min sets the minimum length', () => {
    expect(only('# @min 32\nA=').min).toBe(32)
  })

  it('applies a directive only to the key right below it', () => {
    const [a, b] = parse('# @generate hex32 ci\n# @min 9\nA=\n\nB=')
    expect(a).toMatchObject({ min: 9, generate: { ci: true } })
    expect(b).toMatchObject({ min: 1, generate: undefined })
  })

  it('rejects mistakes loudly instead of ignoring them', () => {
    for (const bad of [
      '# @generate nope\nA=', '# @generate hex32 hex32\nA=', '# @generate hex32 ci ci\nA=', '# @generate hex32 ci extra\nA=',
      '# @prompt now\nA=', '# @prompt\n# @generate\nA=', '# @min\nA=', '# @min 0\nA=', '# @min 1.5\nA=', '# @min x\nA=', '# @min 3 4\nA=',
      '# @generat hex32\nA=',
    ]) expect(() => parse(bad), bad).toThrow(/\.dev\.vars\.example line \d+/)
  })
})

describe('generators', () => {
  it('hex32 makes 64 random hex characters', () => {
    const [a, b] = [generators.hex32!.generate(), generators.hex32!.generate()]
    expect(a).toMatch(/^[a-f0-9]{64}$/)
    expect(a).not.toBe(b)
    expect(generators.hex32!.length).toBe(64)
  })
})

describe('the real .dev.vars.example', () => {
  const entries = parseTemplate(template)
  const byName = (name: string) => entries.find(entry => entry.name === name)!

  it('has an entry for every secret that wrangler.jsonc requires', () => {
    const config = JSON.parse(wrangler.replace(/^\s*\/\/.*$/gm, '')) as { secrets?: { required?: string[] } }
    const required = config.secrets?.required ?? []
    expect(required.length).toBeGreaterThan(0)
    for (const name of required) expect(byName(name), name).toBeDefined()
  })

  it('generates AUTH_PEPPER (never in CI) and SETTINGS_KEY (also in CI), with their minimum lengths', () => {
    expect(byName('AUTH_PEPPER')).toMatchObject({ min: 32, generate: { ci: false, generator: { name: 'hex32' } } })
    expect(byName('SETTINGS_KEY')).toMatchObject({ min: 64, generate: { ci: true, generator: { name: 'hex32' } } })
  })

  it('explains the consequence of losing each generated secret', () => {
    expect(commentLines(byName('AUTH_PEPPER')).join(' ')).toMatch(/lost/i)
    expect(commentLines(byName('SETTINGS_KEY')).join(' ')).toMatch(/lost/i)
  })
})

describe('testBindings', () => {
  it('gives every key a fixed value the key accepts', () => {
    expect(testBindings(parse('# @generate hex32\nKEY=\n# @prompt\n# @min 40\nAPI_TOKEN=\nPLAIN=\n'))).toEqual({
      KEY: '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
      API_TOKEN: 'test-api_token0000000000000000000000000000'.slice(0, 40),
      PLAIN: 'test-plain',
    })
  })
})
