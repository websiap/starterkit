import { Image } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import InstallItem from './InstallItem'
import { listenForInstall } from './install'
import { t } from '@/locale'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/brand', label: t('Logo & aplikasi'), icon: Image, order: 85 },
  ],
  account: InstallItem,
  start: () => listenForInstall(),
})
