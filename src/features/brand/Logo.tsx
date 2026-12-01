/** @jsxImportSource react */
// The uploaded logo in the SPA (sidebar, account screens), with the dark one shown in the dark theme.
import type { Brand } from './brand'
import { cn } from '@/ui/utils'

export function BrandLogo({ logo, alt, className }: { logo: NonNullable<Brand['logo']>; alt: string; className?: string }) {
  if (logo.dark === logo.light) return <img src={logo.light} alt={alt} className={className} />
  return <>
    <img src={logo.light} alt={alt} className={cn(className, 'dark:hidden')} />
    <img src={logo.dark} alt={alt} className={cn(className, 'hidden dark:block')} />
  </>
}
