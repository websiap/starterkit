/** @jsxImportSource react */
import { KeyRound } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'

/** The Backup page's note (`backupNote`): the tokens in the file are sealed with a key the file does not hold. */
export default function BackupNote() {
  return <Alert role="note">
    <KeyRound aria-hidden />
    <AlertTitle>Simpan juga kunci token Cloudflare</AlertTitle>
    <AlertDescription>
      <p>Token Cloudflare di file ini terkunci. Token itu hanya bisa dibaca dengan <code>CF_TOKEN_KEY</code> yang sama dengan aplikasi ini, dan kunci itu tidak ada di dalam file.</p>
      <p>Simpan kunci itu terpisah dari file backup. Kalau aplikasi ini dipasang lewat pemasang Websiap, kuncinya ada di kit pemulihan. Cloudflare tidak bisa menampilkannya lagi.</p>
      <p>Tanpa kunci itu, semua token harus ditempel ulang satu per satu di halaman Akun &amp; token.</p>
    </AlertDescription>
  </Alert>
}
