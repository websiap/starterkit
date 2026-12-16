import { Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { t } from '@/locale'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/users', label: t('Pengguna'), icon: Users, order: 10 },
  ],
})
