Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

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
