/** @jsxImportSource react */
import Settings from '@/features/settings/admin/Settings'
import { EmailBanner } from './EmailGuide'

/**
 * `/admin/settings` with the Email Routing guide's banner above the starter's form. The mailbox serves this path itself
 * (`replace` in src/project/config.ts) because the starter's page has no slot for a plugin; the form is the starter's own.
 */
export default function SettingsPage() {
  return <div className="space-y-6"><EmailBanner /><Settings /></div>
}
