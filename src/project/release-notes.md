Catatan rilis untuk katalog installer. Satu bagian per versi, terbaru di atas, teks biasa tanpa HTML atau format Markdown.

## 0.6.7
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.6.6.
- Mengundang Pengelola, mengirim ulang undangannya, menjadikan seseorang Pengelola, mereset kata sandi Pengelola, atau menyerahkan Super User ke selain Pengelola kini meminta kata sandimu sendiri. Mematikan aturan ini di Pengaturan juga memintanya. Jadi, orang yang memakai perangkatmu tidak bisa mengambil alih akun Pengelola.
- Pengelola yang perannya diturunkan tidak bisa lagi mengirim ulang undangan Pengelola yang dibuat sebelumnya.
- Salah memasukkan kata sandi saat ini ketika mengganti kata sandi kini dibatasi per sesi masuk. Jika batas tercapai, kamu cukup masuk lagi.
- Halaman Backup kini mengingatkan bahwa foto dan file tidak ikut di dalam file backup. Semuanya tetap di akun Cloudflare pemilik aplikasi, jadi simpan juga file aslinya.
- Halaman Koneksi MCP kini memuat panduan pasang untuk setiap aplikasi AI yang diizinkan. Token akses manual bisa diberi nama dan masa berlaku 7, 30, atau 90 hari, atau 1 tahun khusus baca. Tombol "Buat token" muncul di atas setelah Pengelola mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Pencarian dan filter di tabel Anggota tidak lagi kacau saat mengetik cepat.
- Huruf DM Sans kini dimuat langsung dari aplikasi ini, bukan dari Google Fonts.
