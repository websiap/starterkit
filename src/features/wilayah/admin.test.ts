// The two SPA pages of the plugin, rendered without a browser: what an admin reads, and where /app sends whom.
import React, { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import Dashboard from './admin/Dashboard'
import AppHome from './app/AppHome'

const page = (Page: ComponentType, role: 'admin' | 'member') => renderToStaticMarkup(
  createElement(QueryClientProvider, { client: new QueryClient() },
    createElement(MemoryRouter, null, createElement(Routes, null,
      createElement(Route, { element: createElement(Outlet, { context: { user: { id: 1, username: 'x', role } } }) },
        createElement(Route, { path: '/', element: createElement(Page) }))))))

describe('/app', () => {
  const replace = vi.fn()
  beforeEach(() => {
    replace.mockClear()
    vi.stubGlobal('window', { location: { replace } })
    // A server render runs no effects: run them at once, so a redirect made in one is seen.
    vi.spyOn(React, 'useEffect').mockImplementation(effect => { effect() })
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('is where a sign-in lands, and leaves it for /admin with a full page load, which the back button skips', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/login', { cookie })).headers.get('location')).toBe('/app')
    expect((await call('/admin', { cookie })).status).toBe(200)
    expect(page(AppHome, 'admin')).toBe('')
    expect(replace.mock.calls).toEqual([['/admin']])
  })

  it('tells another account that there is nothing to manage, and stays', () => {
    expect(page(AppHome, 'member')).toContain('Tidak ada yang perlu dikelola di sini')
    expect(replace).not.toHaveBeenCalled()
  })
})

describe('/admin', () => {
  it('says that new data comes with a new version of the app, without commands for developers', () => {
    const text = page(Dashboard, 'admin').replace(/\s+/g, ' ')
    expect(text).toContain('Data baru datang bersama versi baru aplikasi. Untuk mendapatkannya, perbarui aplikasi ini.')
    expect(text).not.toMatch(/bun run|sources\.json|deploy/)
  })
})
