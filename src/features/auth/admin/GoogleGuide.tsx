/** @jsxImportSource react */
import { navLabel, roleLabel } from '@/app.config'
import { Button } from '@/ui/components/button'
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/ui/components/sheet'
import { t } from '@/locale'
import { rich } from '@/ui/rich'
import { NewGoogleMembers } from './NewGoogleMembers'

export default function GoogleGuide() {
  const callback = `${window.location.origin}/api/auth/google/callback`
  return <Sheet>
    <SheetTrigger asChild><Button type="button" variant="link" className="h-auto p-0">{t('Panduan konfigurasi')}</Button></SheetTrigger>
    <SheetContent side="right" showCloseButton={false} className="w-full sm:max-w-xl">
    <SheetHeader className="pr-20">
      <SheetTitle>{t('Panduan login Google')}</SheetTitle>
      <SheetDescription>{t('Baca panduan ini tanpa meninggalkan pengaturan. Input yang belum disimpan tetap tersimpan di form.')}</SheetDescription>
    </SheetHeader>
    <SheetClose asChild><Button type="button" variant="ghost" size="sm" className="absolute top-4 right-4">{t('Tutup')}</Button></SheetClose>
    <div className="grid min-h-0 gap-6 overflow-y-auto px-6 pb-6 text-sm">
    <ol className="list-decimal space-y-4 pl-6">
      <li>{rich('Buka {link}. Pilih atau buat project, lalu selesaikan Get started bila diminta.', { link: <a className="underline" href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">Google Auth Platform</a> })}</li>
      <li>{t('Isi Branding: nama aplikasi, email dukungan, dan kontak developer. Di Audience, pilih External untuk pengguna umum atau Internal jika aplikasi hanya untuk organisasi Google Workspace Anda.')}</li>
      <li>{t('Jika status aplikasi masih Testing, tambahkan akun Google yang akan mencoba login pada Audience → Test users. Untuk penggunaan umum, ikuti persyaratan publikasi Google.')}</li>
      <li>{rich('Buka Clients → Create client. Pilih Application type {type}, lalu isi nama client.', { type: <strong>Web application</strong> })}</li>
      <li>{rich('Pada {field}, tambahkan URL berikut persis, termasuk protokol dan port bila ada:', { field: <strong>Authorized redirect URIs</strong> })}<code className="mt-2 block break-all rounded border p-3 select-all">{callback}</code><p className="mt-2">{t('Tambahkan URL localhost dan produksi secara terpisah bila memakai keduanya. Produksi harus HTTPS. Alur server ini tidak memerlukan Authorized JavaScript origins.')}</p></li>
      <li>{rich('Klik Create. Salin {id} dan {secret}. Simpan secret dengan aman saat ditampilkan; Google tidak menampilkannya kembali setelah dialog pembuatan ditutup. Jangan membagikan atau memasukkannya ke Git.', { id: <strong>Client ID</strong>, secret: <strong>Client Secret</strong> })}</li>
      <li>{t('Tutup panduan ini, lalu isi Client ID dan Client Secret pada form Login Google. Aktifkan login Google dan klik Simpan. Secret disimpan terenkripsi dan hanya status tersimpan yang ditampilkan.')}</li>
      <li className="space-y-2"><NewGoogleMembers /><p>{t('Akun Google baru menjadi {member}, bukan {admin}. Akun lama yang memakai kata sandi tidak ikut tersambung ke Google.', { member: roleLabel('member'), admin: roleLabel('admin') })}</p></li>
    </ol>
    <p>{rich('Jika muncul {code}, cocokkan Authorized redirect URIs dengan URL di atas. Jika akses ditolak saat Testing, periksa daftar Test users. Jika secret hilang, buat secret pengganti di Google lalu simpan nilai baru di {settings}.', { code: <code>redirect_uri_mismatch</code>, settings: navLabel('/admin/settings', t('Pengaturan')) })}</p>
    <p>{t('Cadangkan SETTINGS_KEY bersama database: tanpa kunci itu secret tersimpan tidak dapat dibaca kembali.')}</p>
    <a className="underline" href="https://developers.google.com/identity/protocols/oauth2/web-server#creatingcred" target="_blank" rel="noreferrer">{t('Dokumentasi resmi Google')}</a>
    </div>
    </SheetContent>
  </Sheet>
}
