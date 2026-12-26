import { describe, expect, it } from 'vitest'
import { defineSettings } from '@/features/settings/define'
import { buildRegistry, registry } from '@/features/settings/registry'

const siteSection = { id: 'site', title: 'Situs', order: 0 }
const authSection = { id: 'auth', title: 'Akun', order: 100 }

const files = {
  site: { default: defineSettings({
    sections: [siteSection],
    settings: { 'site.title': { section: 'site', type: 'text', label: 'Judul', default: 'Starter', required: true } },
  }) },
  auth: { default: defineSettings({
    sections: [authSection],
    settings: {
      'auth.publicSignup': { section: 'auth', type: 'boolean', label: 'Pendaftaran', default: false, public: true },
      'auth.minLength': { section: 'auth', type: 'number', label: 'Panjang', default: 12, min: 8 },
    },
  }) },
}
const at = (name: keyof typeof files) => `/src/features/${name}/settings.ts`
const modules = { [at('auth')]: files.auth, [at('site')]: files.site }

describe('buildRegistry', () => {
  it('merges files, sorts sections by order then id, and keeps declaration order of settings', () => {
    const built = buildRegistry(modules)
    expect(built.sections.map(s => s.id)).toEqual(['site', 'auth'])
    expect(built.sections[1].keys).toEqual(['auth.publicSignup', 'auth.minLength'])
    expect(Object.keys(built.settings).sort()).toEqual(['auth.minLength', 'auth.publicSignup', 'site.title'])
  })

  it('breaks section order ties by id', () => {
    const tie = { default: defineSettings({ sections: [{ id: 'aaa', title: 'A', order: 100 }], settings: {} }) }
    expect(buildRegistry({ ...modules, '/src/features/aaa/settings.ts': tie }).sections.map(s => s.id)).toEqual(['site', 'aaa', 'auth'])
  })

  it('rejects malformed keys', () => {
    for (const key of ['title', 'Site.title', 'site.Title', 'site.', '.title', 'site.my-title', 'site.a.b']) {
      const bad = { default: { sections: [siteSection], settings: { [key]: { section: 'site', type: 'boolean', label: 'x', default: false } } } }
      expect(() => buildRegistry({ '/x/settings.ts': bad as never }), key).toThrow(/key/i)
    }
  })

  it('rejects a duplicate key and names both files', () => {
    const dup = { default: defineSettings({ sections: [], settings: { 'site.title': { section: 'site', type: 'text', label: 'Lagi', default: '' } } }) }
    expect(() => buildRegistry({ ...modules, '/src/features/other/settings.ts': dup })).toThrow(/site\.title.*features\/site.*features\/other|site\.title.*features\/other.*features\/site/s)
  })

  it('rejects a duplicate section id', () => {
    const dup = { default: defineSettings({ sections: [{ id: 'site', title: 'Lain', order: 5 }], settings: {} }) }
    expect(() => buildRegistry({ ...modules, '/src/features/other/settings.ts': dup })).toThrow(/section.*site/i)
  })

  it('rejects a setting in an unknown section', () => {
    const bad = { default: defineSettings({ sections: [], settings: { 'ghost.value': { section: 'nowhere', type: 'boolean', label: 'x', default: false } } }) }
    expect(() => buildRegistry({ '/src/features/ghost/settings.ts': bad })).toThrow(/nowhere/)
  })

  it('rejects a section id that is not a simple identifier', () => {
    const bad = { default: defineSettings({ sections: [{ id: 'Bad Id', title: 'x', order: 1 }], settings: {} }) }
    expect(() => buildRegistry({ '/x/settings.ts': bad })).toThrow(/section/i)
  })

  it('rejects a default that does not pass the setting’s own validation', () => {
    const bad = { default: defineSettings({ sections: [siteSection], settings: { 'site.name': { section: 'site', type: 'text', label: 'x', default: '', required: true } } }) }
    expect(() => buildRegistry({ '/x/settings.ts': bad })).toThrow(/default.*site\.name/is)
  })

  it('rejects public on a secret even when the type system was bypassed', () => {
    const bad = { default: { sections: [siteSection], settings: { 'site.token': { section: 'site', type: 'secret', label: 'x', public: true } } } }
    expect(() => buildRegistry({ '/x/settings.ts': bad as never })).toThrow(/secret.*public|public.*secret/i)
  })

  it('rejects a secret that declares a default', () => {
    const bad = { default: { sections: [siteSection], settings: { 'site.token': { section: 'site', type: 'secret', label: 'x', default: 'abc' } } } }
    expect(() => buildRegistry({ '/x/settings.ts': bad as never })).toThrow(/secret.*default|default.*secret/i)
  })
})

describe('overrides', () => {
  it('changes default, label, description, and hidden only, without mutating the declaration', () => {
    const built = buildRegistry(modules, { 'site.title': { default: 'Ruang', label: 'Nama situs', description: 'Tampil di header.', hidden: true } })
    expect(built.settings['site.title']).toMatchObject({ default: 'Ruang', label: 'Nama situs', description: 'Tampil di header.', hidden: true, type: 'text' })
    expect(files.site.default.settings['site.title']).toMatchObject({ default: 'Starter', label: 'Judul' })
  })

  it('fixes at its default what the project hides, not what the declaration hides itself or a disabled plugin has', () => {
    const declared = { default: defineSettings({ sections: [siteSection], settings: { 'site.version': { section: 'site', type: 'number', label: 'Versi', default: 0, hidden: true } } }) }
    const overrides = { 'auth.publicSignup': { hidden: true }, 'auth.minLength': { hidden: false } }
    expect([...buildRegistry(modules, overrides).fixed]).toEqual(['auth.publicSignup'])
    expect([...buildRegistry({ '/x/settings.ts': declared }, { 'site.version': { hidden: true, default: 1 } }).fixed]).toEqual([])
    expect([...buildRegistry(modules, {}, ['auth']).fixed]).toEqual([])
  })

  it('rejects an override of an unknown key', () => {
    expect(() => buildRegistry(modules, { 'site.nope': { label: 'x' } })).toThrow(/site\.nope/)
  })

  it('rejects overriding any other field', () => {
    for (const field of ['type', 'section', 'public', 'required', 'options', 'validate']) {
      expect(() => buildRegistry(modules, { 'site.title': { [field]: 'x' } as never }), field).toThrow(new RegExp(field))
    }
  })

  it('rejects an overridden default that fails validation', () => {
    expect(() => buildRegistry(modules, { 'auth.minLength': { default: 3 } })).toThrow(/default.*auth\.minLength/is)
    expect(() => buildRegistry(modules, { 'site.title': { default: '' } })).toThrow(/default.*site\.title/is)
  })

  it('rejects overriding the default of a secret', () => {
    const secret = { default: defineSettings({ sections: [siteSection], settings: { 'site.token': { section: 'site', type: 'secret', label: 'x' } } }) }
    expect(() => buildRegistry({ '/x/settings.ts': secret }, { 'site.token': { default: 'abc' } as never })).toThrow(/site\.token/)
  })
})

describe('section toggle', () => {
  const withToggle = (toggle: string) => ({ [at('auth')]: { default: { ...files.auth.default, sections: [{ ...authSection, toggle }] } }, [at('site')]: files.site })

  it('keeps a boolean setting of the same section', () => {
    expect(buildRegistry(withToggle('auth.publicSignup')).sections.find(s => s.id === 'auth')?.toggle).toBe('auth.publicSignup')
  })

  it('refuses an unknown key, a setting of another section, and one that is not boolean', () => {
    for (const toggle of ['auth.nope', 'site.title', 'auth.minLength']) {
      expect(() => buildRegistry(withToggle(toggle)), toggle).toThrow(/toggle/)
    }
  })
})

describe('disabled plugins', () => {
  it('hides their settings, even against an override, and keeps their defaults readable', () => {
    const built = buildRegistry(modules, { 'auth.minLength': { hidden: false, default: 14 } }, ['auth'])
    expect(built.settings['auth.publicSignup']).toMatchObject({ hidden: true, default: false })
    expect(built.settings['auth.minLength']).toMatchObject({ hidden: true, default: 14 })
    expect(built.settings['site.title'].hidden).toBeUndefined()
  })
})

describe('registry (real files)', () => {
  it('imports without throwing and exposes sorted sections', () => {
    const orders = registry.sections.map(s => s.order)
    expect(orders).toEqual([...orders].sort((a, b) => a - b))
  })
})
