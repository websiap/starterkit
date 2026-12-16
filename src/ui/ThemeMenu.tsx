/** @jsxImportSource react */
import { Monitor, Moon, Sun } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { setTheme, useTheme, type Theme } from '@/ui/theme'
import { t } from '@/locale'

export const THEME_OPTIONS = [
  { value: 'light', label: t('Terang'), icon: Sun },
  { value: 'dark', label: t('Gelap'), icon: Moon },
  { value: 'system', label: t('Sistem'), icon: Monitor },
] as const

/** Radio items for choosing a theme. Reused inside the sidebar account menu's submenu. */
export function ThemeRadioItems() {
  const { theme } = useTheme()
  return <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as Theme)}>
    {THEME_OPTIONS.map(({ value, label, icon: Icon }) => <DropdownMenuRadioItem key={value} value={value}><Icon />{label}</DropdownMenuRadioItem>)}
  </DropdownMenuRadioGroup>
}

/** Standalone icon button with the same three choices, for screens without a sidebar. */
export function ThemeMenu({ className }: { className?: string }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant="outline" size="icon" className={className} aria-label={t('Ganti tema')}><Sun className="dark:hidden" /><Moon className="hidden dark:block" /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end"><ThemeRadioItems /></DropdownMenuContent>
  </DropdownMenu>
}
