/** @jsxImportSource react */
import { Info } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'

/** Shown on the starter's Backup page: what the file leaves out (the images are in R2, media.ts). */
export const BackupNote = () => <Alert role="note">
  <Info aria-hidden />
  <AlertTitle>Gambar tidak ikut</AlertTitle>
  <AlertDescription>Gambar yang Anda unggah untuk acara dan halaman depan (sampul, galeri, dan logo) tidak ada di file ini, jadi simpan juga file gambar aslinya.</AlertDescription>
</Alert>
