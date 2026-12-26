/** @jsxImportSource react */
import type { ComponentType } from 'react'
import { ImageOff } from 'lucide-react'
import { t } from '@/locale'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import type { ClientPlugin } from '@/ui/pages'

/** Shown when the app keeps files in R2 and no client says so in its own words. */
export function FilesNote() {
  return <Alert role="note">
    <ImageOff aria-hidden />
    <AlertTitle>{t('Foto dan file tidak ikut')}</AlertTitle>
    <AlertDescription>
      <p>{t('Foto dan file yang tersimpan di aplikasi ini tidak ada di dalam file backup. Semuanya tetap tersimpan di akun Cloudflare pemilik aplikasi. Simpan juga file aslinya.')}</p>
    </AlertDescription>
  </Alert>
}

/** The clients' own notes (`backupNote`): what the file leaves out. Without any, the default one if there are `files`. */
export function backupNotes(clients: ClientPlugin[], files: boolean): ComponentType[] {
  const own = clients.flatMap(client => client.backupNote ? [client.backupNote] : [])
  return own.length || !files ? own : [FilesNote]
}
