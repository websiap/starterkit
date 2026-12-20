/** @jsxImportSource react */
import { ExternalLink } from 'lucide-react'
import { Button } from '@/ui/components/button'

/** Topbar link from the admin shell to the public storefront (opens in a new tab). */
export function StorefrontLink() {
  return (
    <Button variant="outline" size="sm" asChild>
      <a href="/" target="_blank" rel="noopener noreferrer" className="whitespace-nowrap">
        <ExternalLink className="size-4" />
        <span>Lihat Toko</span>
      </a>
    </Button>
  )
}
