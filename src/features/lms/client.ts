import { BookOpen, GraduationCap, LayoutDashboard, Library } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Kursus saya', icon: GraduationCap, order: 0 },
    { area: 'admin', path: '/admin', label: 'Dashboard', icon: LayoutDashboard, order: 0 },
    { area: 'admin', path: '/admin/courses', label: 'Kursus', icon: BookOpen, order: 10 },
  ],
  links: [{ area: 'app', href: '/', label: 'Katalog kursus', icon: Library }],
})
