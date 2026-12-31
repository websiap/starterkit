Catatan rilis untuk katalog installer. Satu bagian per versi, terbaru di atas, teks biasa tanpa HTML atau format Markdown.

## 0.6.1
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.6.0.

Isi brankas dan master password Anda tidak berubah. Aplikasi Bitwarden yang sudah terhubung tetap bisa dipakai.

Kalau versi Anda sekarang 0.5.0 atau lebih lama, buka Sampah di brankas dulu, lalu pulihkan yang masih perlu. Isi yang sudah lebih dari 30 hari di sana akan dihapus selamanya setelah Anda memperbarui.

- Menambah admin, menjadikan seseorang admin, dan mengganti kata sandi admin di halaman Pengguna sekarang meminta kata sandi akun Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin. Aturan ini bisa dimatikan di Pengaturan, bagian Akun & Login.
- Kalau pengguna hanya boleh masuk lewat Google, Anda sekarang bisa menambah orang dengan mengisi email Google-nya di halaman Pengguna.
- Halaman Pengguna tidak ada di menu samping. Buka lewat alamat /admin/users di situs Anda.
- Salah mengisi kata sandi lama berkali-kali saat menggantinya sekarang dibatasi.
- Pencarian dan filter di tabel Pengguna tidak lagi saling membatalkan saat diubah dengan cepat.

Kata sandi akun dan master password itu berbeda. Mengganti atau mereset kata sandi akun tidak bisa membuka brankas kalau Anda lupa master password.
