What changed per version, for the people who use the app (shown by the installer). Newest first.

## 0.2.2
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.2.1.

Produk, pesanan, pembayaran, voucher, ulasan, halaman, dan statistik toko Anda tidak berubah.

- Menambah admin, menjadikan seseorang admin, dan mengganti kata sandi admin di halaman Pengguna sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin. Aturan ini bisa dimatikan di Pengaturan, bagian Akun & Login.
- Salah mengisi kata sandi lama berkali-kali saat menggantinya sekarang dibatasi.
- Pencarian dan filter di tabel Pengguna tidak lagi saling membatalkan saat diubah dengan cepat.

Kalau Anda menghubungkan aplikasi AI:
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan admin.
- Token bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca.
- Tombol "Buat token" muncul setelah admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Claude Code dan Codex sekarang tampil dengan namanya sendiri di daftar koneksi.
- Aplikasi AI yang terhubung hanya bisa membaca profil akun Anda. Data toko belum bisa dibaca atau diubah dari sana.

## 0.2.1
Versi ini memberi tahu Anda jika email toko gagal terkirim.

- Beranda kini menampilkan peringatan jika email gagal: sejak kapan, berapa email, apa sebabnya, dan apa yang perlu dilakukan. Peringatan hilang sendiri setelah email berhasil terkirim.
- Setelah pengaturan email Anda perbaiki dan simpan, email yang masih menunggu langsung dicoba lagi.
- Email yang gagal lebih dari sekitar 9 jam tidak dicoba lagi. Beranda menampilkan pesanan lunas yang belum mendapat email, supaya Anda bisa mengirim ulang.
- Setiap pesanan menunjukkan apakah emailnya sudah terkirim. Tombol "Kirim ulang email" kini juga ada untuk pesanan yang menunggu pembayaran.
- Pembeli yang meminta kode Area Pembeli diberi tahu jika toko sedang bermasalah mengirim email.
- Baru di Pengaturan, bagian Toko: "Email pemberitahuan toko". Pemberitahuan pesanan baru dan laporan transfer dikirim ke alamat ini. Jika kosong, pemberitahuan tetap dikirim ke email di profil admin seperti sebelumnya.
- Halaman Backup kini menjelaskan bahwa foto dan file tidak ikut di dalam file backup. Simpan juga file aslinya.

Yang perlu Anda lakukan: buka Beranda setelah memperbarui. Jika ada peringatan tentang email, ikuti petunjuknya.

Data toko tidak berubah bentuk, jadi Anda bisa kembali ke versi 0.2.0 kapan saja.

## 0.2.0
Versi ini melengkapi penjualan produk digital. Data toko yang sudah ada tetap utuh.

- Flash sale: harga khusus dengan waktu mulai, waktu selesai, dan kuota. Hitung mundurnya tampil di halaman produk dan checkout.
- Add-on: tawarkan tambahan di checkout, lengkap dengan file atau link sendiri.
- Ulasan pembeli: pembeli memberi bintang dan ulasan dari Area Pembeli. Anda bisa membalas atau menyembunyikannya di menu Ulasan.
- Deskripsi produk boleh memakai HTML: tebal, daftar, link, dan gambar.
- Blok teks kini menampilkan ganti baris seperti yang Anda ketik. Blok yang sudah ada tidak berubah sampai teksnya Anda ubah.
- Pertanyaan pilihan: pembeli memilih jawaban dari daftar yang Anda buat, bukan hanya mengetik bebas.
- Jumlah terjual: tampilkan "12 terjual" di halaman dan kartu produk. Nyalakan per produk di formulir produk. Pesanan lunas yang lama ikut dihitung.
- Video produk: tambahkan link YouTube atau TikTok, dan videonya diputar di halaman produk.
- Impor produk digital dari lynk.id memakai kunci API Anda.
- Meta Pixel dan Google Analytics di Pengaturan > Pelacakan iklan. Bawaannya, pengunjung ditanya dulu sebelum pelacakan dimulai.

Yang perlu Anda tahu: ulasan langsung aktif untuk semua produk. Matikan per produk lewat "Tampilkan ulasan" di formulir produk.
