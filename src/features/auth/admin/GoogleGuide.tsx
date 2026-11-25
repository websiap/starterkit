/** @jsxImportSource react */
import { Button } from '@/ui/components/button'
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/ui/components/sheet'

export default function GoogleGuide() {
  const callback = `${window.location.origin}/api/auth/google/callback`
  return <Sheet>
    <SheetTrigger asChild><Button type="button" variant="link" className="h-auto p-0">Panduan konfigurasi</Button></SheetTrigger>
    <SheetContent side="right" showCloseButton={false} className="w-full sm:max-w-xl">
    <SheetHeader className="pr-20">
      <SheetTitle>Panduan login Google</SheetTitle>
      <SheetDescription>Baca panduan ini tanpa meninggalkan pengaturan. Input yang belum disimpan tetap tersimpan di form.</SheetDescription>
    </SheetHeader>
    <SheetClose asChild><Button type="button" variant="ghost" size="sm" className="absolute top-4 right-4">Tutup</Button></SheetClose>
    <div className="grid min-h-0 gap-6 overflow-y-auto px-6 pb-6 text-sm">
    <ol className="list-decimal space-y-4 pl-6">
      <li>Buka <a className="underline" href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">Google Auth Platform</a>. Pilih atau buat project, lalu selesaikan Get started bila diminta.</li>
      <li>Isi Branding: nama aplikasi, email dukungan, dan kontak developer. Di Audience, pilih External untuk pengguna umum atau Internal jika aplikasi hanya untuk organisasi Google Workspace Anda.</li>
      <li>Jika status aplikasi masih Testing, tambahkan akun Google yang akan mencoba login pada Audience → Test users. Untuk penggunaan umum, ikuti persyaratan publikasi Google.</li>
      <li>Buka Clients → Create client. Pilih Application type <strong>Web application</strong>, lalu isi nama client.</li>
      <li>Pada <strong>Authorized redirect URIs</strong>, tambahkan URL berikut persis, termasuk protokol dan port bila ada:<code className="mt-2 block break-all rounded border p-3 select-all">{callback}</code><p className="mt-2">Tambahkan URL localhost dan produksi secara terpisah bila memakai keduanya. Produksi harus HTTPS. Alur server ini tidak memerlukan Authorized JavaScript origins.</p></li>
      <li>Klik Create. Salin <strong>Client ID</strong> dan <strong>Client Secret</strong>. Simpan secret dengan aman saat ditampilkan; Google tidak menampilkannya kembali setelah dialog pembuatan ditutup. Jangan membagikan atau memasukkannya ke Git.</li>
      <li>Tutup panduan ini, lalu isi Client ID dan Client Secret pada form Login Google. Aktifkan login Google dan klik Simpan. Secret disimpan terenkripsi dan hanya status tersimpan yang ditampilkan.</li>
      <li>Untuk menerima pengguna baru, aktifkan <strong>Pendaftaran publik</strong> pada Akun &amp; Login. Akun Google baru menjadi member, bukan admin. Akun lama tidak digabung otomatis berdasarkan email.</li>
    </ol>
    <p>Jika muncul <code>redirect_uri_mismatch</code>, cocokkan Authorized redirect URIs dengan URL di atas. Jika akses ditolak saat Testing, periksa daftar Test users. Jika secret hilang, buat secret pengganti di Google lalu simpan nilai baru di Pengaturan.</p>
    <p>Cadangkan SETTINGS_KEY bersama database: tanpa kunci itu secret tersimpan tidak dapat dibaca kembali.</p>
    <a className="underline" href="https://developers.google.com/identity/protocols/oauth2/web-server#creatingcred" target="_blank" rel="noreferrer">Dokumentasi resmi Google</a>
    </div>
    </SheetContent>
  </Sheet>
}
