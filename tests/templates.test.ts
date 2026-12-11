import { describe, expect, it } from 'vitest'
import style from '../src/ui/style.css?raw'
import packageJson from '../package.json?raw'
import { fillTemplate, placeholdersIn, PLACEHOLDERS, templateTarget, TEMPLATE_ROOT } from '../scripts/lib/templates'

// The project templates (templates/project) that `bun run new-project` copies: their prototype theme must stay the
// starter's theme, their CDN versions the ones package.json pins, and their placeholders the ones it fills.
const templates = import.meta.glob<string>('/templates/project/**/*', { query: '?raw', import: 'default', eager: true })
const files = Object.entries(templates).map(([path, text]) => ({ path: path.slice(`/${TEMPLATE_ROOT}`.length), text }))
const theme = files.find(({ path }) => path === 'docs/prototypes/assets/theme.js')?.text ?? ''

/** The custom properties declared in the block opened by the line `selector {` (top level, so not `.dark ::selection`). */
function declarations(css: string, selector: string): Record<string, string> {
  const start = css.split('\n').findIndex((line) => line.trimEnd() === `${selector} {`)
  if (start === -1) throw new Error(`No ${selector} block.`)
  const rest = css.split('\n').slice(start + 1).join('\n')
  const body = rest.slice(0, rest.indexOf('}'))
  return Object.fromEntries(body.split(';').map((part) => part.trim()).filter((part) => part.startsWith('--'))
    .map((part) => { const colon = part.indexOf(':'); return [part.slice(0, colon).trim(), part.slice(colon + 1).trim()] }))
}

describe('project templates', () => {
  it('exist', () => {
    expect(files.map(({ path }) => path)).toEqual(expect.arrayContaining(['AGENTS.project.md', 'docs/SPEC.md', 'docs/PLAN.md', 'docs/HANDOFF.md', 'docs/prototypes/index.html', 'docs/prototypes/assets/theme.js']))
  })

  it.each([':root', '.dark', '@theme inline'])('prototype theme: %s has the tokens of src/ui/style.css', (selector) => {
    const expected = declarations(style, selector)
    expect(Object.keys(expected).length).toBeGreaterThan(10)
    expect(declarations(theme, selector)).toEqual(expected)
  })

  it('load Tailwind and Lucide from the CDN at the versions package.json pins', () => {
    const { dependencies, devDependencies } = JSON.parse(packageJson) as Record<string, Record<string, string>>
    const pinned = { '@tailwindcss/browser': devDependencies.tailwindcss, lucide: dependencies['lucide-react'] }
    const loads = files.flatMap(({ path, text }) => [...text.matchAll(/cdn\.jsdelivr\.net\/npm\/(@?[\w/-]+?)@([\w.-]+)/g)]
      .map(([, name, version]) => ({ path, name, version })))
    expect(loads.length).toBeGreaterThan(0)
    for (const { path, name, version } of loads) {
      expect(Object.keys(pinned), `${path} loads ${name}`).toContain(name)
      expect(`${name}@${version}`, path).toBe(`${name}@${pinned[name as keyof typeof pinned].replace(/^\^/, '')}`)
    }
  })

  it('use only the placeholders new-project fills', () => {
    for (const { path, text } of files) {
      expect(PLACEHOLDERS, path).toEqual(expect.arrayContaining(placeholdersIn(text)))
      expect(() => templateTarget(path, 'absensi')).not.toThrow()
    }
  })
})

describe('fillTemplate and templateTarget', () => {
  const values = { project: 'absensi', appName: 'Absensi Sekolah', date: '2026-12-11' }

  it('fills every placeholder and refuses an unknown one', () => {
    expect(fillTemplate('# {{appName}} ({{project}}), {{date}}: {{project}}', values)).toBe('# Absensi Sekolah (absensi), 2026-12-11: absensi')
    expect(() => fillTemplate('{{projct}}', values)).toThrow('Unknown placeholder {{projct}}.')
  })

  it('puts docs under docs/<project>/ and AGENTS.project.md at the root', () => {
    expect(templateTarget('docs/prototypes/assets/theme.js', 'absensi')).toBe('docs/absensi/prototypes/assets/theme.js')
    expect(templateTarget('AGENTS.project.md', 'absensi')).toBe('AGENTS.project.md')
    expect(() => templateTarget('README.md', 'absensi')).toThrow()
  })
})
