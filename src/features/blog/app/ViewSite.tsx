/** @jsxImportSource react */
import { ExternalLink } from 'lucide-react'
import { Button } from '@/ui/components/button'

/** The top bar's way to the public blog, opened in a new tab to keep the editor where it is. */
export function ViewSite() {
  return <Button asChild variant="outline" size="sm">
    <a href="/" target="_blank" rel="noreferrer"><ExternalLink /><span className="hidden sm:inline">Lihat situs</span><span className="sr-only sm:hidden">Lihat situs (tab baru)</span></a>
  </Button>
}
