/** @jsxImportSource react */
// "Pasang aplikasi" in the account menu: the browser's install dialog, or on iPhone/iPad how to add it to the home
// screen. Hidden when the site has no icon (not installable), when opened as the installed app, or when the browser
// offers neither.
import { useSyncExternalStore } from 'react'
import { MonitorDown } from 'lucide-react'
import { toast } from 'sonner'
import { DropdownMenuItem } from '@/ui/components/dropdown-menu'
import type { AccountItemProps } from '@/ui/pages'
import { usePublicSettings } from '@/ui/site'
import { brandOf } from './brand'
import { appleMobile, canPrompt, installed, promptInstall, subscribeInstall } from './install'
import { t } from '@/locale'

const IOS_HELP = t('Ketuk tombol Bagikan di Safari, lalu pilih "Tambahkan ke Layar Utama".')

export default function InstallItem(props: AccountItemProps) {
  const { icon } = brandOf(usePublicSettings())
  const prompt = useSyncExternalStore(subscribeInstall, canPrompt)
  if (!icon || installed() || (!prompt && !appleMobile())) return null
  async function install() {
    if (!await promptInstall()) toast.info(IOS_HELP, { duration: 10_000 })
  }
  const content = <><MonitorDown className={props.variant === 'drawer' ? 'size-5 shrink-0' : undefined} />{t('Pasang aplikasi')}</>
  return props.variant === 'menu'
    ? <DropdownMenuItem onSelect={() => void install()}>{content}</DropdownMenuItem>
    : <button type="button" className={props.className} onClick={() => void install()}>{content}</button>
}
