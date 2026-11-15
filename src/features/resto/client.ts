import { Store } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import ActiveOutlet from './app/ActiveOutlet'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/resto', label: 'Restoran', icon: Store, order: 30 },
    { area: 'admin', path: '/admin/resto', label: 'Perusahaan restoran', icon: Store, order: 20 },
  ],
  // The outlet in the URL and its live status, at the right end of the top bar.
  header: { app: ActiveOutlet },
})
