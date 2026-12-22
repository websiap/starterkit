/** @jsxImportSource react */
import { Alert, AlertDescription } from '@/ui/components/alert'

/** On the admin Backup page: what the file leaves out. */
export function BackupNote() {
  return <Alert role="note"><AlertDescription><p>Gambar dan PDF tidak ikut dalam file backup. File itu tersimpan di Cloudflare R2, bucket <strong>keepit-files</strong>; salin isinya terpisah.</p></AlertDescription></Alert>
}
