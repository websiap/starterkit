Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.1.3
Membuat token akses manual di halaman Koneksi MCP kini lebih mudah ditemukan.

- Di bagian atas halaman Koneksi MCP (menu Integrasi) kini ada tombol "Buat token" yang membuka formulir token dalam jendela sendiri. Tautan "Buat token" juga tampil di tab panduan Claude Code, Codex, Cursor, dan Aplikasi lain.
- Tombol "Buat token" muncul setelah admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP. Bila MCP aktif tetapi Coding agent belum diizinkan, Admin melihat petunjuknya di halaman itu.
- Tombol itu terlihat oleh Admin, serta oleh Penyusun dan Anggota bila MCP dibuka untuk Semua pengguna.
- Setelah token dibuat, jendela tidak tertutup saat menekan Escape atau mengklik di luarnya, dan halaman bertanya dulu bila Anda akan meninggalkannya. Tutup dengan tombol "Saya sudah menyalin token" setelah token disalin.

## 0.1.2
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.1.

Versi ini menjaga akses admin dan mempermudah menghubungkan aplikasi AI.

- Menjadikan seseorang Admin, menambah akun admin, dan mengganti kata sandi akun admin lain kini meminta kata sandi Anda sendiri. Ini berlaku di halaman Pengguna dan di Peran & Grup, supaya orang lain yang memakai perangkat Anda tidak bisa mengambil alih aplikasi. Admin bisa mematikannya di Pengaturan.
- Admin yang hanya masuk dengan Google perlu punya kata sandi untuk melakukan hal di atas. Admin lain bisa memasangnya di halaman Pengguna.
- Di Peran & Grup, akun yang masih menunggu login Google pertama tidak bisa dijadikan Admin. Tunggu sampai orangnya masuk.
- Saat mengganti kata sandi di Profil, lima kali salah mengisi kata sandi saat ini membuat Anda harus menunggu sampai 15 menit, atau keluar lalu masuk lagi.
- Di tabel Pengguna, Laporan, dan Log Aktivitas, mengetik pencarian sambil memilih filter tidak lagi membatalkan salah satunya.
- Tombol "Hapus" pada file yang diunggah kini bertanya dulu. File itu hilang dari isian, tetapi tetap disimpan bila masih dipakai di tempat lain, misalnya di eksekusi lain, komentar, atau halaman SOP.
- File pada tugas atau eksekusi yang sudah selesai tidak bisa dihapus atau diganti. Buka kembali tugasnya dulu.
- Halaman Koneksi MCP kini berisi cara memasang untuk setiap aplikasi: Claude, ChatGPT, Gemini, Claude Code, Codex, Cursor, dan aplikasi lain. Yang tampil hanya aplikasi yang diizinkan admin, setelah admin mengaktifkan MCP di Pengaturan.
- Token akses manual di halaman itu bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun. Token yang bisa menulis berlaku paling lama 90 hari. Token lama tetap berlaku sampai tanggal berakhirnya.

## 0.1.1
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.0.

Versi ini menjaga pekerjaan organisasi saat sebuah akun dihapus.

- Dulu, menghapus akun ikut menghapus alur kerja, halaman SOP, komentar, jadwal, dan formulir publik yang dibuat akun itu. Sekarang akun yang masih punya pekerjaan organisasi tidak bisa dihapus. Aplikasi menyebutkan pekerjaannya dan menyarankan "Nonaktifkan": orangnya tidak bisa masuk lagi, dan semua pekerjaannya tetap ada. Pekerjaan yang sudah terhapus di versi lama tidak bisa dikembalikan oleh pembaruan ini.
- Jadwal, formulir publik, tautan, dan pemicu berhenti selama akun pembuatnya nonaktif. Untuk melanjutkannya, simpan atau buat ulang dengan akun lain.
- File yang diganti dengan file baru kini dihapus dari penyimpanan, jadi tempatnya tidak habis oleh file lama. File lama tetap disimpan bila masih dipakai di eksekusi, versi alur kerja, halaman SOP, atau komentar, atau bila sudah ikut dalam tugas yang selesai atau diputuskan.
- Tulisan di layar dan pesan kesalahan kini memakai bahasa sehari-hari. Beberapa nama berubah: "field" menjadi "isian", "widget" menjadi "blok", "Stop Task" menjadi "tugas penghenti", dan tab "Logika" menjadi "Aturan".
- Nama peran juga berubah: Builder menjadi Penyusun, User menjadi Anggota, dan Guest menjadi Tamu. Hak aksesnya tetap sama.
- Menu "Pustaka" kini ditandai saat Anda menyusun alur kerja. Dulu yang ditandai "Tugas Saya". Tautan lama ke alur kerja tetap bisa dibuka.
