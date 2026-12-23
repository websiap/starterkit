import { describe, expect, it } from 'vitest'
import packageJson from '../package.json?raw'

// The agent skills in .agents/skills (Claude Code reads them through the symlink .claude/skills). Every harness needs
// the frontmatter below; the commands and starter paths they name must exist, so a renamed script or file fails here.
const skills = Object.entries(import.meta.glob<string>('/.agents/skills/*/SKILL.md', { query: '?raw', import: 'default', eager: true }))
  .map(([path, text]) => ({ folder: path.split('/')[3], text }))
const repoFiles = Object.keys(import.meta.glob(['/{src,scripts,docs,tests,templates}/**/*', '/.github/**/*']))
const scripts = Object.keys((JSON.parse(packageJson) as { scripts: Record<string, string> }).scripts)

const SKILLS = ['websiap-add-plugin', 'websiap-handoff', 'websiap-new-project', 'websiap-orchestrator', 'websiap-plan',
  'websiap-prototype', 'websiap-release', 'websiap-spec', 'websiap-sync-upstream']
const MAX_LINES = 120

function frontmatter(text: string): Record<string, string> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text)
  if (!match) return {}
  return Object.fromEntries(match[1].split('\n').map((line) => {
    const colon = line.indexOf(':')
    return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()]
  }))
}

describe('agent skills', () => {
  it('are all present', () => {
    expect(skills.map(({ folder }) => folder).sort()).toEqual(SKILLS)
  })

  describe.each(skills)('$folder', ({ folder, text }) => {
    it('has a name equal to its folder and a description', () => {
      const { name, description } = frontmatter(text)
      expect(name).toBe(folder)
      expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(description?.length ?? 0).toBeGreaterThan(50)
      expect(description!.length).toBeLessThanOrEqual(1024)
    })

    it(`stays short (at most ${MAX_LINES} lines)`, () => {
      expect(text.split('\n').length).toBeLessThanOrEqual(MAX_LINES)
    })

    it('names only package scripts that exist', () => {
      const named = [...text.matchAll(/bun run ([a-z][a-z0-9:-]*)/g)].map((match) => match[1])
      expect(named.filter((script) => !scripts.includes(script))).toEqual([])
    })

    it('names only starter paths that exist', () => {
      // Paths in backticks under the starter's top folders; placeholders (<project>) and src/project (a project's own
      // folder, which the starter does not have) are left out.
      const paths = [...text.matchAll(/`((?:src|scripts|docs|tests|templates|\.github)\/[^`\s]*)`/g)].map((match) => match[1])
        .filter((path) => !/[<{*]/.test(path) && !path.startsWith('src/project/'))
      const missing = paths.filter((path) => !repoFiles.some((file) => file === `/${path}` || file.startsWith(`/${path.replace(/\/?$/, '/')}`)))
      expect(missing).toEqual([])
    })
  })
})
