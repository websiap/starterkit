import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import style from '../src/ui/style.css?raw'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Field, FieldError } from '@/ui/Field'
import { CopyButton, clipboardErrorMessage } from '@/ui/CopyButton'
import { Switch } from '@/ui/components/switch'
import { cn } from '@/ui/utils'

const IS_STARTER = Object.keys(import.meta.glob('/src/project/**')).length === 0

function declarations(css: string, selector: string): Record<string, string> {
  const lines = css.split('\n')
  const start = lines.findIndex((line) => line.trimEnd() === `${selector} {`)
  if (start === -1) throw new Error(`No ${selector} block.`)
  const body = lines.slice(start + 1).join('\n')
  return Object.fromEntries(
    body.slice(0, body.indexOf('}'))
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.startsWith('--'))
      .map((part) => {
        const colon = part.indexOf(':')
        return [part.slice(0, colon).trim(), part.slice(colon + 1).trim()]
      }),
  )
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

function luminance([r, g, b]: [number, number, number]): number {
  const linear = (channel: number) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

function blend(fg: [number, number, number], bg: [number, number, number], alpha: number): [number, number, number] {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ]
}

describe.skipIf(!IS_STARTER)('theme token contrast', () => {
  const light = declarations(style, ':root')
  const dark = declarations(style, '.dark')

  it('keeps control borders (--input) at least 3:1 on card and background in both themes', () => {
    for (const [name, tokens] of [['light', light], ['dark', dark]] as const) {
      const input = parseHex(tokens['--input']!)
      expect(contrast(input, parseHex(tokens['--card']!)), `${name} --input on --card`).toBeGreaterThanOrEqual(3)
      expect(contrast(input, parseHex(tokens['--background']!)), `${name} --input on --background`).toBeGreaterThanOrEqual(3)
    }
  })

  it('keeps success and warning badge text at least 4.5:1 on tinted backgrounds', () => {
    for (const [name, tokens] of [['light', light], ['dark', dark]] as const) {
      for (const variant of ['--success', '--warning'] as const) {
        const fg = parseHex(tokens[variant]!)
        for (const surface of ['--card', '--background'] as const) {
          const bg = parseHex(tokens[surface]!)
          expect(contrast(fg, blend(fg, bg, 0.15)), `${name} ${variant} on /15 ${surface}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
    expect(contrast(parseHex(light['--success']!), blend(parseHex(light['--success']!), parseHex(light['--card']!), 0.25))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(parseHex(light['--warning']!), blend(parseHex(light['--warning']!), parseHex(light['--card']!), 0.25))).toBeGreaterThanOrEqual(4.5)
  })

  it('defines touch control height token and puts coarse hit-area rules inside @layer components', () => {
    expect(light['--control-h']).toBe('2.25rem')
    expect(style).toMatch(/@media\s*\(pointer:\s*coarse\)\s*\{\s*:root\s*\{\s*--control-h:\s*2\.75rem/)
    expect(style).toMatch(/@layer components\s*\{\s*@media\s*\(pointer:\s*coarse\)/)
  })

  it('gives unchecked Switch a bordered light track and visible thumb in both themes', () => {
    const html = renderToStaticMarkup(createElement(Switch, { checked: false }))
    expect(html).toContain('data-[state=unchecked]:border-input')
    expect(html).toContain('data-[state=unchecked]:bg-muted')
    expect(html).toContain('dark:data-[state=unchecked]:bg-background')
    expect(html).toContain('data-[state=unchecked]:bg-muted-foreground')
  })
})

describe('Field', () => {
  it('links label, control, hint, and error via id and aria attributes', () => {
    const html = renderToStaticMarkup(
      createElement(Field, {
        id: 'email',
        label: 'Email',
        hint: 'Untuk notifikasi.',
        error: 'Wajib diisi.',
        required: true,
        children: createElement(Input, { type: 'email', 'aria-describedby': 'existing' }),
      }),
    )
    expect(html).toContain('for="email"')
    expect(html).toContain('id="email"')
    expect(html).toContain('aria-describedby="existing email-hint email-error"')
    expect(html).toContain('aria-invalid="true"')
    expect(html).toContain('aria-required="true"')
    expect(html).toContain('role="alert"')
    expect(html).toContain('(wajib)')
  })

  it('supports render props and optional marker', () => {
    const html = renderToStaticMarkup(
      createElement(Field, {
        id: 'role',
        label: 'Peran',
        optional: true,
        children: (props) => createElement('select', props, createElement('option', { value: 'a' }, 'A')),
      }),
    )
    expect(html).toContain('for="role"')
    expect(html).toContain('<select id="role">')
    expect(html).toContain('(opsional)')
  })

  it('renders a fieldset for groups', () => {
    const html = renderToStaticMarkup(
      createElement(Field, {
        id: 'mode',
        label: 'Mode',
        hint: 'Pilih satu.',
        error: 'Harus dipilih.',
        group: true,
        required: true,
        children: createElement('div', null, 'options'),
      }),
    )
    expect(html).toContain('<fieldset')
    expect(html).toContain('<legend')
    expect(html).toContain('aria-describedby="mode-hint mode-error"')
    expect(html).toContain('aria-invalid="true"')
    expect(html).toContain('role="alert"')
  })

  it('renders FieldError only when non-empty', () => {
    expect(renderToStaticMarkup(createElement(FieldError, { id: 'e' }, ''))).toBe('')
    expect(renderToStaticMarkup(createElement(FieldError, { id: 'e' }, 'Salah.'))).toBe('<p id="e" role="alert" class="text-xs text-destructive">Salah.</p>')
  })
})

describe('Button loading state and touch override', () => {
  it('renders identically without loading', () => {
    const html = renderToStaticMarkup(createElement(Button, null, 'Simpan'))
    expect(html).not.toContain('aria-busy')
    expect(html).not.toContain('data-loading')
    expect(html).not.toContain('data-slot="button-content"')
    expect(html).toContain('h-[var(--control-h,2.25rem)]')
  })

  it('shows a reduced-motion spinner, keeps text for width/name, and blocks clicks while loading', () => {
    const html = renderToStaticMarkup(createElement(Button, { loading: true }, 'Simpan'))
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('data-loading="true"')
    expect(html).toContain('disabled=""')
    expect(html).toContain('data-slot="button-content"')
    expect(html).toContain('opacity-0')
    expect(html).toContain('motion-reduce:animate-none')
  })

  it('keeps asChild working with and without loading', () => {
    const idle = renderToStaticMarkup(createElement(Button, { asChild: true }, createElement('a', { href: '/x' }, 'Link')))
    expect(idle).toContain('<a href="/x"')
    const busy = renderToStaticMarkup(createElement(Button, { asChild: true, loading: true }, createElement('a', { href: '/x' }, 'Link')))
    expect(busy).toContain('<a href="/x"')
    expect(busy).toContain('aria-busy="true"')
    expect(busy).not.toContain('data-slot="button-content"')
  })

  it('lets explicit height and size utilities override --control-h fallback classes', () => {
    expect(cn('h-[var(--control-h,2.25rem)]', 'h-8')).toBe('h-8')
    expect(cn('h-[var(--control-h,2.25rem)]', 'h-10')).toBe('h-10')
    expect(cn('h-[var(--control-h,2.25rem)]', 'h-auto')).toBe('h-auto')
    expect(cn('h-[var(--control-h,2.25rem)]', 'h-[30px]')).toBe('h-[30px]')
    expect(cn('size-[var(--control-h,2.25rem)]', 'size-8')).toBe('size-8')
    expect(cn('size-[var(--control-h,2.25rem)]', 'size-6')).toBe('size-6')
  })
})

describe('CopyButton', () => {
  it('renders button without disabling and with polite announcement region', () => {
    const html = renderToStaticMarkup(createElement(CopyButton, { text: 'hello' }))
    expect(html).toContain('Salin')
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
    expect(html).not.toContain('disabled=""')
    expect(html).not.toContain('aria-busy')
  })

  it('uses aria-label for icon-only buttons with fallback size', () => {
    const html = renderToStaticMarkup(createElement(CopyButton, { text: 'hello', size: 'icon', label: 'Salin alamat' }))
    expect(html).toContain('aria-label="Salin alamat"')
    expect(html).toContain('size-[var(--control-h,2.25rem)]')
  })

  it('gives actionable guidance when clipboard fails', () => {
    expect(clipboardErrorMessage(false)).toMatch(/HTTPS/i)
    expect(clipboardErrorMessage(true)).toMatch(/papan klip|browser/i)
  })
})
