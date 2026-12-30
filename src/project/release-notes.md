Catatan rilis untuk katalog installer. Satu bagian per versi, terbaru di atas, teks biasa tanpa HTML atau format Markdown.

## 0.1.2
Jadwal harian dan mingguan sekarang bisa diatur sesuai zona waktu setempat.
- Saat membuat jadwal Setiap Hari atau Setiap Minggu, Anda bisa memilih WIB (UTC+7), WITA (UTC+8), WIT (UTC+9), atau UTC. Jadwal baru langsung memakai WIB pukul 07.00.
- Untuk jadwal mingguan, hari juga mengikuti zona waktu yang dipilih.
- Jadwal yang sudah dibuat sebelumnya tetap berjalan di waktu yang sama seperti dulu dan ditampilkan sebagai UTC sampai Anda mengubahnya.
- Tombol kirim di formulir publik sekarang tampil lebih rapi.

## 0.1.1
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.0.
- Pengiriman WhatsApp lewat Meta sekarang memakai versi terbaru, karena versi lama berhenti pada 21 Januari 2027. Setelah memperbarui, coba kirim satu pesan ke nomor sendiri.
- Menambah admin, menjadikan seseorang admin, atau mengganti kata sandi admin lain sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin.
- Salah memasukkan kata sandi lama saat menggantinya sekarang dibatasi.
- Admin bisa mengubah nama tampilan akun di halaman Pengguna.
- Jika member hanya boleh masuk lewat Google, admin tetap bisa menambah member baru dengan alamat email Google mereka.
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan. Token untuk aplikasi AI bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca. Tombol "Buat token" muncul setelah admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Pencarian dan filter di tabel Pengguna tidak lagi kacau saat diubah dengan cepat.
- Di ponsel, menu langsung tertutup setelah dipilih.
- Huruf di aplikasi tidak lagi diambil dari Google, jadi alamat internet pengunjung tidak ikut terkirim ke sana.
- Pembuatan backup lebih ringan untuk data yang besar.
