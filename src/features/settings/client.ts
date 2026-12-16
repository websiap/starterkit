import { Settings } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { t } from '@/locale'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/settings', label: t('Pengaturan'), icon: Settings, order: 80 },
  ],
})
