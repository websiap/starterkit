What changed per version, for the people who use the app (shown by the installer). Newest first.

## 0.1.4
Halaman publik kini lebih cepat dan lebih menjaga privasi. Data bisnis, kode QR, hitungan scan, dan akun Anda tidak berubah.

- Huruf di halaman depan, FAQ, dan Pesan Kartu kini dimuat dari aplikasi sendiri, bukan dari Google.
- Kotak isian lebih jelas dan tombol lebih mudah diketuk di layar ponsel.
- Bagian unggah logo di menu Logo & aplikasi kini menampilkan pratinjau file dengan lebih rapi.
- Alamat yang tidak ada di area akun tidak lagi menandai menu samping seolah sedang aktif.
- Panduan koneksi aplikasi AI kini menulis Grok Build (dulu Cursor).

## 0.1.3
Perbaikan pencarian Google Maps, pengaturan akun, dan tampilan layar. Data bisnis, kode QR, hitungan scan, dan akun Anda tidak berubah.

- Pencarian lokasi di halaman Aktifkan QR Code kini memakai pencarian Google Maps yang baru.
- Tanpa kunci Google Maps atau saat pencarian gagal, Anda tetap bisa mengisi Nama Bisnis dan Link Google Review sendiri.
- Pilihan Minta kata sandi saat mengubah akun Super admin di Pengaturan bagian Akun & Login disembunyikan karena tidak terpakai di aplikasi ini.
- Tulisan di halaman Pengaturan, Backup, Masuk, dan Koneksi MCP kini memakai sebutan Super admin dan Pemilik.
- Panduan izin tulis di Pengaturan bagian Akses MCP tidak lagi menyebut catatan.
- Isi halaman yang lebar tidak lagi melebar melewati tepi layar.

## 0.1.2
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.1.

Data bisnis, kode QR, hitungan scan, akun pemilik, dan pengaturan Anda tidak berubah. Kode QR dan kartu NFC yang sudah dicetak tetap bisa dipakai.

- Tombol "Tambah Bisnis" dan kartu bisnis di halaman Semua Bisnis sekarang langsung membuka halamannya dengan benar.
- Salah mengisi kata sandi lama berkali-kali saat menggantinya sekarang dibatasi.

Kalau Anda menghubungkan aplikasi AI:
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan Super admin.
- Token bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca.
- Tombol "Buat token" muncul setelah Super admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Claude Code dan Codex sekarang tampil dengan namanya sendiri di daftar koneksi.
- Aplikasi AI yang terhubung hanya bisa membaca profil akun Anda. Data bisnis dan hitungan scan belum bisa dibaca dari sana.

## 0.1.1
Versi ini memperbaiki keamanan, hitungan scan, dan halaman depan. Data, akun, pengaturan, dan kode QR yang sudah dicetak tetap berlaku.

- Keamanan: nama bisnis yang berisi kode program tidak bisa lagi menjalankan kode itu di halaman cetak dan halaman penilaian.
- Scan kartu dari tombol "Cetak QR" kini ikut dihitung, juga untuk bisnis yang dibuat lewat Tambah Bisnis. Scan sebelum pembaruan ini tidak bisa dihitung ulang.
- Pencarian Google Maps di Tambah Bisnis kini memakai kunci Google Maps dari Pengaturan. Tanpa kunci, isi nama dan link ulasan sendiri seperti biasa.
- Angka "Pemilik Aktif" di Dashboard admin tidak lagi menghitung akun admin.
- Halaman depan kini netral: nama situs Anda, penjelasan singkat, dan tombol Masuk. Promosi kartu, harga, dan tombol ke Tokopedia dan Shopee tidak lagi tampil dengan sendirinya.
- Baru: menu Logo & aplikasi, untuk memasang logo dan ikon Anda sendiri.

Yang perlu Anda lakukan:
- Sebelum memperbarui, unduh file backup di menu Backup. Setelah diperbarui, aplikasi tidak bisa dikembalikan ke versi 0.1.0.
- Jika Anda menjual kartu dan ingin tombol toko tampil lagi: masuk sebagai admin, buka Pengaturan, lalu isi alamat toko dan harga di bagian "Penjualan kartu". Halaman Pesan Kartu terbuka lagi setelah satu alamat toko diisi.
- Untuk mengganti nama di halaman depan, buka Pengaturan, bagian Situs, lalu ubah "Nama situs".

## 0.1.0
Versi pertama.

- Kode QR untuk tiap bisnis yang membuka halaman ulasan Google.
- Lembar berisi banyak kode QR kosong, yang dihubungkan ke bisnis setelah dicetak.
- Tulis dan kunci stiker NFC lewat Chrome di Android.
- Akun untuk tiap pemilik bisnis, dengan tautan undangan.
