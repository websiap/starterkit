/** @jsxImportSource react */
import { createElement } from 'react'
import { APP_ICONS, DEFAULT_ICON, isAppIcon } from '../icons'

/** An app or tag icon SVG (icons.ts). */
export function AppIconSvg({ icon, className = 'size-4' }: { icon: string; className?: string }) {
  const { node } = APP_ICONS[isAppIcon(icon) ? icon : DEFAULT_ICON]
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {node.map(([tag, { key, ...attributes }], index) => createElement(tag, { key: key ?? index, ...attributes }))}
  </svg>
}

/** An app's icon (icons.ts) in a rounded tile. */
export function AppIcon({ icon, className = 'size-10' }: { icon: string; className?: string }) {
  return <span data-app-icon={icon} className={`grid shrink-0 place-items-center rounded-xl bg-primary/10 text-primary ${className}`} aria-hidden="true">
    <AppIconSvg icon={icon} className="size-[55%]" />
  </span>
}
