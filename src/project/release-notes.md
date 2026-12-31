Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.7.2
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.7.1.

Situs yang sudah terhubung, jadwal, backup, laporan, dan tautan laporan Anda tidak berubah. Connector di situs yang sudah versi 0.6.1 tidak perlu diperbarui.

- Menambah admin, menjadikan seseorang admin, dan mengganti kata sandi admin di halaman Pengguna sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin. Aturan ini bisa dimatikan di Pengaturan, bagian Akun & Login. Mematikannya juga meminta kata sandi Anda.
- Salah mengisi kata sandi lama berkali-kali saat menggantinya sekarang dibatasi.
- Pencarian dan filter di tabel Pengguna tidak lagi saling membatalkan saat diubah dengan cepat.
- Di layar tablet atau laptop kecil, halaman satu situs tidak lagi terlalu lebar. Kalau tidak muat, hanya barisan tabnya yang digeser ke samping.

## 0.7.1
Nama aplikasi sekarang ditulis JagaWP, bukan lagi Jagawp. Yang berubah hanya tulisannya: situs yang sudah terhubung tetap terhubung, dan data Anda tidak berubah.

Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu dari menu Backup.

Yang perlu Anda lakukan: setelah memperbarui aplikasi, buka menu Pembaruan. Connector versi 0.6.1 ditawarkan untuk situs Anda. Perbarui dari sana, supaya nama baru juga tampil di WordPress, yaitu di daftar plugin dan di menu Pengaturan. Tidak perlu menghubungkan ulang situs. Connector 0.6.0 tetap bekerja, tetapi perbarui dulu sebelum memulihkan situs dari backup.

Kalau connector di sebuah situs masih versi 0.1, perbarui sekali secara manual. Tautan unduhnya ada di halaman situs itu.

Kalau Anda pernah mengubah "Nama situs" di Pengaturan, nama buatan Anda tetap dipakai.

- Pemulihan situs dari backup tidak lagi berhenti di tengah jalan karena terhalang halaman pemeliharaannya sendiri. Ini bisa terjadi di situs yang besar atau lambat.
- Di HP, menu samping langsung tertutup setelah Anda memilih halaman.
- Huruf tampilan sekarang disimpan di aplikasi sendiri, tidak lagi diambil dari Google.
- Kalau login hanya lewat Google, admin sekarang bisa menambah pengguna dengan alamat email Google orang itu di halaman Pengguna.
