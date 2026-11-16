import { describe, expect, it } from 'vitest'
import { coreEdits, pluginNames } from '../scripts/lib/core-edits'

const starterPlugins = pluginNames(['src/features/auth/plugin.ts', 'src/features/auth/server.ts', 'src/features/list/contract.ts', 'src/features/notes/plugin.ts', 'src/features/notes/routes/api/notes/index.ts'].join('\n'))

describe('pluginNames', () => {
  it('lists the folders with a plugin.ts', () => {
    expect([...starterPlugins].sort()).toEqual(['auth', 'notes'])
  })
})

describe('coreEdits', () => {
  it('allows the shared files and the project\'s own files', () => {
    const diff = ['M\twrangler.jsonc', 'M\tpackage.json', 'M\tbun.lock', 'M\tsrc/durable-objects.ts', 'M\t.dev.vars.example', 'A\tsrc/project/config.ts', 'A\tsrc/features/menu/plugin.ts', 'A\tsrc/features/list/extra.ts', 'A\tAGENTS.project.md'].join('\n')
    expect(coreEdits(diff, starterPlugins)).toEqual([])
  })

  it('reports edited and deleted starter files, and files added to a starter plugin', () => {
    const diff = ['M\tsrc/ui/Shell.tsx', 'D\tsrc/features/notes/server.ts', 'A\tsrc/features/auth/routes/api/activate.ts', 'T\tsrc/index.tsx', ''].join('\n')
    expect(coreEdits(diff, starterPlugins)).toEqual([
      { file: 'src/features/auth/routes/api/activate.ts', change: 'added inside a starter plugin' },
      { file: 'src/features/notes/server.ts', change: 'deleted' },
      { file: 'src/index.tsx', change: 'modified' },
      { file: 'src/ui/Shell.tsx', change: 'modified' },
    ])
  })
})
