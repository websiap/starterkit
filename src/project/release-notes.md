Catatan rilis untuk katalog installer. Satu bagian per versi, terbaru di atas, teks biasa tanpa HTML atau format Markdown.

## 0.4.1
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.4.0.
- Menambah admin, menjadikan seseorang admin, atau mengganti kata sandi admin lain sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin. Berlaku juga saat reset kata sandi admin di halaman Karyawan dan saat mematikan pengaturan ini di Akun & Login.
- Salah memasukkan kata sandi lama saat menggantinya sekarang dibatasi.
- Jika member hanya boleh masuk lewat Google, admin tetap bisa menambah akun member baru dengan alamat email Google mereka di halaman Pengguna. Data karyawan tetap di halaman Karyawan.
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan. Token untuk aplikasi AI bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca. Tombol "Buat token" muncul di atas setelah admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Nama Claude Code dan Codex sekarang tampil jelas di halaman persetujuan dan daftar koneksi MCP.
- Pencarian dan filter di tabel tidak lagi kacau saat diubah dengan cepat.
- Tombol "Atur ulang" juga menghapus teks pencarian yang belum diterapkan.
- Berpindah antara area karyawan dan admin lewat tautan sekarang memuat halaman baru dengan benar.
