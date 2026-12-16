import { DatabaseBackup } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { t } from '@/locale'

export default defineClient({
  nav: [
    { area: 'admin', path: '/admin/backup', label: t('Backup'), icon: DatabaseBackup, order: 90 },
  ],
})
