/** @jsxImportSource react */
// The plugin's layout serves both SPA bundles (/app and /admin, `layout` in client.ts). A page of the other bundle is
// not in this router: it needs a full page load. `AppLink` and `useAppNavigate` pick the right one by the path.
import { forwardRef, useCallback, useEffect, type ComponentProps, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useIntent } from './continuity'
import { warmHref } from './warm'

/** Delegation covers sidebar, room tabs and ordinary in-app links without wrapper markup. */
export function useWarmNavigation(enabled: boolean) {
  const { pathname, search } = useLocation()
  const resolve = useCallback((target: Element) => {
    const link = target.closest<HTMLAnchorElement>('a[href]')
    if (link && !link.download && (!link.target || link.target === '_self') && link.origin === window.location.origin) return () => warmHref(link.href)
  }, [])
  useIntent(undefined, resolve, enabled)
  useEffect(() => { if (enabled) warmHref(`${pathname}${search}`, true) }, [pathname, search, enabled])
}

const areaOf = (path: string) => path.startsWith('/admin') ? 'admin' : 'app'

/** Whether `href` is a page of the bundle that is running now. */
export const inThisArea = (href: string) => areaOf(href) === areaOf(window.location.pathname)

/** A router link inside this bundle, a plain link to the other one. */
export const AppLink = forwardRef<HTMLAnchorElement, ComponentProps<typeof Link> & { to: string }>(function AppLink({ to, ...props }, ref) {
  return inThisArea(to) ? <Link ref={ref} to={to} {...props} /> : <a ref={ref} href={to} {...props} />
})

/** `NavLink` inside this bundle (highlighted when current), a plain link to the other one. Other props reach the `<a>`. */
export const AppNavLink = forwardRef<HTMLAnchorElement, Omit<ComponentProps<'a'>, 'href'> & { to: string; end?: boolean; children?: ReactNode }>(function AppNavLink({ to, end, children, ...rest }, ref) {
  if (inThisArea(to)) return <NavLink ref={ref} to={to} end={end} {...rest}>{children}</NavLink>
  const { pathname } = window.location
  const current = end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`)
  return <a ref={ref} href={to} aria-current={current ? 'page' : undefined} {...rest}>{children}</a>
})

/** `navigate`, with a full page load for a page of the other bundle. */
export function useAppNavigate() {
  const navigate = useNavigate()
  return (href: string) => inThisArea(href.split('?')[0]!) ? navigate(href) : window.location.assign(href)
}
