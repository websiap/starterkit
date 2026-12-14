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
      : <img src="/brand/icon-websiap.svg" alt="" width="28" height="28" className="rounded-md" />}
  </div>
}

export function MemberBrand({ brand }: SidebarHeaderProps) {
  const title = useSiteTitle()
  if (brandOf(usePublicSettings()).logo || title.toLowerCase() !== 'websiap') return brand
  return <SidebarMenuButton size="lg" asChild>
    <Link to="/app" aria-label={`${title}, aplikasi saya`}>
      <img src="/brand/icon-websiap.svg" alt="" width="32" height="32" className="hidden shrink-0 rounded-lg group-data-[collapsible=icon]:block" />
      <span className="websiap-wordmark group-data-[collapsible=icon]:hidden" aria-hidden="true" />
    </Link>
  </SidebarMenuButton>
}
