Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.5.2
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.5.1.

Data wilayah, alamat API, dan jawabannya tidak berubah. Program yang memakai API Anda tidak perlu diubah.

- Menambah admin, menjadikan seseorang admin, dan mengganti kata sandi admin di halaman Pengguna sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin. Aturan ini bisa dimatikan di Pengaturan, bagian Akun & Login.
- Salah mengisi kata sandi lama berkali-kali saat menggantinya sekarang dibatasi.
- Pencarian dan filter di tabel Pengguna tidak lagi saling membatalkan saat diubah dengan cepat.

Kalau Anda menghubungkan aplikasi AI ke akun Anda:
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan admin.
- Token bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca.
- Tombol "Buat token" muncul setelah admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Claude Code dan Codex sekarang tampil dengan namanya sendiri di daftar koneksi.
- Aplikasi AI yang terhubung lewat halaman itu hanya bisa membaca profil akun Anda. Untuk data wilayah tanpa akun, pakai alamat MCP publik di halaman Dokumentasi API.

## 0.5.1
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu dari menu Backup.

Data wilayah, alamat API, dan jawabannya tidak berubah. Program yang memakai API Anda tidak perlu diubah.

- Setelah masuk sebagai admin, halaman Data wilayah langsung terbuka. Pesan "Halaman belum bisa dimuat" tidak muncul lagi.
- Halaman Data wilayah dan Perubahan data kini menjelaskan bahwa data baru datang bersama versi baru aplikasi. Data tidak diperbarui sendiri.
- Halaman Perubahan data kini menulis bahwa 552 provinsi dan kabupaten/kota mendapat data luas dan penduduk di versi 0.5.0. Dulu tertulis datanya berganti, padahal baru ditambahkan.
- Menu Koneksi MCP kini ada di menu samping admin.
- Di HP, menu samping langsung tertutup setelah Anda memilih halaman.
- Halaman masuk dan halaman admin tidak lagi mengambil huruf dari Google. Hurufnya sudah ada di dalam aplikasi.
- Admin bisa mengisi nama tampilan pengguna di menu Pengguna.
