/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { brandOf } from '@/features/brand/brand'
import { BrandLogo } from '@/features/brand/Logo'
import { SidebarMenuButton } from '@/ui/components/sidebar'
import type { SidebarHeaderProps } from '@/ui/pages'
import { usePublicSettings, useSiteTitle } from '@/ui/site'

export function MobileMark() {
  const { logo } = brandOf(usePublicSettings())
  return <div className="md:hidden">
    {logo ? <BrandLogo logo={logo} alt="" className="h-7 w-auto max-w-16 object-contain" />
      : <img src="/websiap.svg" alt="" width="28" height="28" className="rounded-lg dark:bg-white" />}
  </div>
}

export function MemberBrand({ brand }: SidebarHeaderProps) {
  const title = useSiteTitle()
  if (brandOf(usePublicSettings()).logo) return brand
  return <SidebarMenuButton size="lg" asChild>
    <Link to="/app" aria-label={`${title}, aplikasi saya`}>
      <img src="/websiap.svg" alt="" width="32" height="32" className="shrink-0 rounded-lg dark:bg-white" />
      <span className="text-lg font-extrabold tracking-tight">{title}</span>
    </Link>
  </SidebarMenuButton>
}
