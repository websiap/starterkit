import { Image } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import InstallItem from './InstallItem'
import { listenForInstall } from './install'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/brand', label: 'Logo & aplikasi', icon: Image, order: 85 },
  ],
  account: InstallItem,
  start: () => listenForInstall(),
})
