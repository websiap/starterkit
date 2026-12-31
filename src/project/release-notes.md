Catatan rilis untuk katalog installer. Satu bagian per versi, terbaru di atas, teks biasa tanpa HTML atau format Markdown.

## 0.6.1
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.6.0.
- Menambah admin, menjadikan akun lain admin, atau mengganti kata sandi admin lain di halaman Pengguna sekarang meminta kata sandi akun Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin. Mematikan aturan ini di Pengaturan, bagian Akun & Login, juga meminta kata sandi akun Anda.
- Salah memasukkan kata sandi lama saat menggantinya sekarang dibatasi.
- Mengganti atau mereset kata sandi akun tidak mengubah isi brankas atau master password Anda. Jika lupa master password, mereset kata sandi akun tidak bisa membuka brankas.
- Jika pengguna hanya boleh masuk lewat Google, admin tetap bisa menambah akun baru dengan alamat email Google mereka di halaman Pengguna. Setelah akun ditambahkan, minta orangnya masuk dengan Google memakai email itu.
- Pencarian dan filter di tabel Pengguna tidak lagi kacau saat diubah dengan cepat.
- Halaman Pengguna tidak tampil di menu samping; buka alamat /admin/users bila perlu mengatur akun.
