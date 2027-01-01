import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import style from '../src/ui/style.css?raw'
import { NativeSelect } from '@/ui/components/native-select'
import { Field } from '@/ui/Field'
import { FileUpload, formatFileSize, matchesAccept } from '@/ui/FileUpload'
import { StatusBadge, STATUS_TONE_VARIANT, type StatusMap } from '@/ui/StatusBadge'
import { currentNavItem, isNotFoundRoute, pageRoutes, type NavGroup } from '@/ui/pages'
import { Home, FileText } from 'lucide-react'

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

describe('NativeSelect', () => {
  it('renders a styled native select with --control-h fallback, 16px mobile text, chevron, and dark-mode options', () => {
    const html = renderToStaticMarkup(
      createElement(NativeSelect, { name: 'status', defaultValue: 'draft', wrapperClassName: 'sm:w-72' },
        createElement('option', { value: 'draft' }, 'Draf'),
        createElement('option', { value: 'published' }, 'Terbit'),
      ),
    )
    expect(html).toContain('data-slot="native-select-wrapper"')
    expect(html).toContain('sm:w-72')
    expect(html).toContain('data-slot="native-select"')
    expect(html).toContain('h-[var(--control-h,2.25rem)]')
    expect(html).toContain('text-base')
    expect(html).toContain('md:text-sm')
    expect(html).toContain('data-slot="native-select-icon"')
    expect(html).toContain('[&amp;_option]:bg-popover')
    expect(html).toContain('[&amp;_option]:text-popover-foreground')
  })

  it('wires Field id, aria-describedby, aria-invalid, and aria-required directly onto <select>', () => {
    const html = renderToStaticMarkup(
      createElement(Field, {
        id: 'role',
        label: 'Peran',
        hint: 'Pilih satu',
        error: 'Wajib diisi',
        required: true,
        children: createElement(NativeSelect, null, createElement('option', { value: 'member' }, 'Member')),
      }),
    )
    expect(html).toContain('for="role"')
    expect(html).toMatch(/<select[^>]*id="role"/)
    expect(html).toMatch(/<select[^>]*aria-describedby="role-hint role-error"/)
    expect(html).toMatch(/<select[^>]*aria-invalid="true"/)
    expect(html).toMatch(/<select[^>]*aria-required="true"/)
  })
})

describe('StatusBadge', () => {
  const MAP = {
    draft: { label: 'Draf', tone: 'neutral' },
    pending: { label: 'Menunggu', tone: 'warning' },
    paid: { label: 'Lunas', tone: 'success' },
    failed: { label: 'Gagal', tone: 'destructive' },
    processing: { label: 'Diproses', tone: 'info' },
  } as const satisfies StatusMap<'draft' | 'pending' | 'paid' | 'failed' | 'processing'>

  it('renders label text alongside the mapped badge variant and tone', () => {
    for (const [status, meta] of Object.entries(MAP) as [keyof typeof MAP, (typeof MAP)[keyof typeof MAP]][]) {
      const html = renderToStaticMarkup(createElement(StatusBadge, { status, map: MAP }))
      expect(html).toContain('data-slot="status-badge"')
      expect(html).toContain(`data-tone="${meta.tone}"`)
      expect(html).toContain(`data-variant="${STATUS_TONE_VARIANT[meta.tone]}"`)
      expect(html).toContain(meta.label)
    }
  })

  it.skipIf(!IS_STARTER)('keeps info badge text at least 4.5:1 on tinted card and background in both themes', () => {
    const light = declarations(style, ':root')
    const dark = declarations(style, '.dark')
    for (const [name, tokens] of [['light', light], ['dark', dark]] as const) {
      const fg = parseHex(tokens['--info']!)
      for (const surface of ['--card', '--background'] as const) {
        const bg = parseHex(tokens[surface]!)
        expect(contrast(fg, blend(fg, bg, 0.15)), `${name} --info on /15 ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    expect(contrast(parseHex(light['--info']!), blend(parseHex(light['--info']!), parseHex(light['--card']!), 0.25))).toBeGreaterThanOrEqual(4.5)
  })

  it('falls back to a neutral badge with raw status text when an unknown status arrives at runtime', () => {
    const html = renderToStaticMarkup(createElement(StatusBadge, { status: 'legacy_status' as keyof typeof MAP, map: MAP }))
    expect(html).toContain('data-slot="status-badge"')
    expect(html).toContain('data-tone="neutral"')
    expect(html).toContain('data-variant="secondary"')
    expect(html).toContain('legacy_status')
  })
})

describe('FileUpload', () => {
  it('validates accept MIME types, wildcards, and extensions', () => {
    const png = new File(['abc'], 'logo.png', { type: 'image/png' })
    const svg = new File(['<svg/>'], 'mark.svg', { type: 'image/svg+xml' })
    const pdf = new File(['%PDF'], 'doc.pdf', { type: 'application/pdf' })
    expect(matchesAccept(png, 'image/png,image/jpeg')).toBe(true)
    expect(matchesAccept(svg, 'image/*')).toBe(true)
    expect(matchesAccept(svg, '.svg')).toBe(true)
    expect(matchesAccept(pdf, 'image/png,image/jpeg,.svg')).toBe(false)
    expect(matchesAccept(pdf, undefined)).toBe(true)
  })

  it('formats byte sizes for B, KB, and MB', () => {
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(2048)).toBe('2 KB')
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5 MB')
  })

  it('renders drop area, picker button, capture attribute, and progress bar', () => {
    const html = renderToStaticMarkup(
      createElement(FileUpload, {
        id: 'photo',
        file: null,
        onChange: () => {},
        accept: 'image/*',
        capture: 'environment',
        progress: 45,
        'aria-label': 'Unggah foto',
      }),
    )
    expect(html).toContain('data-slot="file-upload"')
    expect(html).toContain('type="file"')
    expect(html).toContain('accept="image/*"')
    expect(html).toContain('capture="environment"')
    expect(html).toContain('role="progressbar"')
    expect(html).toContain('aria-valuenow="45"')
    expect(html).toContain('peer-focus-visible:ring-ring/50')
    expect(html).toContain('tabindex="-1"')
    expect(html).not.toContain('required=""')
  })

  it('does not block form submission via native required when a file is chosen or absent', () => {
    const file = new File(['abc'], 'logo.png', { type: 'image/png' })
    const withFile = renderToStaticMarkup(createElement(FileUpload, { id: 'f1', file, onChange: () => {}, required: true }))
    const withoutFile = renderToStaticMarkup(createElement(FileUpload, { id: 'f2', file: null, onChange: () => {}, required: true }))
    expect(withFile).not.toContain('required=""')
    expect(withoutFile).not.toContain('required=""')
    expect(withoutFile).toContain('aria-required="true"')
  })
})

describe('navigation active state on 404 routes', () => {
  const groups: NavGroup[] = [{
    label: 'Menu',
    items: [
      { path: '/app', href: '/app', label: 'Beranda', icon: Home },
      { path: '/app/notes', href: '/app/notes', label: 'Catatan', icon: FileText },
    ],
  }]

  it('marks the area catch-all route as notFound', () => {
    const routes = pageRoutes('app', {
      '/src/features/home/routes/app/index.tsx': { default: () => null },
    }, {})
    const catchAll = routes.find((route) => route.path === '/app/*')
    expect(catchAll).toBeDefined()
    expect(isNotFoundRoute([{ handle: catchAll?.handle }])).toBe(true)
    expect(isNotFoundRoute([{ handle: undefined }])).toBe(false)
  })

  it('returns undefined on notFound pages while keeping parent highlighting on real subpages', () => {
    expect(currentNavItem('/app', groups, false)?.label).toBe('Beranda')
    expect(currentNavItem('/app/notes/new', groups, false)?.label).toBe('Catatan')
    expect(currentNavItem('/app/notes/123/edit', groups, false)?.label).toBe('Catatan')
    expect(currentNavItem('/app/tidak-ada', groups, true)).toBeUndefined()
    expect(currentNavItem('/app/notes/a/b/c', groups, true)).toBeUndefined()
    expect(currentNavItem('/app/profile', groups, false)).toBeUndefined()
  })
})
