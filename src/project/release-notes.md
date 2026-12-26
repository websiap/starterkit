Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.1.3
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu dari menu Backup.

Penting: orang luar tidak bisa lagi mendaftar sendiri menjadi Tim CS. Dulu ada pengaturan "Pendaftaran publik", yang awalnya mati. Kalau menyala, siapa pun yang mendaftar bisa membaca semua percakapan dan prospek, juga membalas pelanggan. Sekarang pendaftaran selalu tertutup, juga kalau dulu menyala.

Yang perlu Anda lakukan: kalau "Pendaftaran publik" pernah menyala, buka menu Pengguna dan nonaktifkan akun yang tidak Anda kenal. Akun lama tidak dihapus otomatis.

Hanya Pemilik yang bisa menambah orang: buka menu Pengguna, lalu "Tambah pengguna". Di mode login "Google-only untuk pengguna", cukup isi email Google orangnya.

Baru: halaman Balasan Otomatis. Buat jawaban tetap dan menu pilihan yang dikirim tanpa AI. Tersedia contoh untuk jenis usaha Anda dan pratinjau untuk mencobanya. Pilihan menu tampil sebagai tombol atau daftar di Telegram dan WhatsApp Cloud API, dan sebagai daftar bernomor di GOWA.

Yang berubah pada bot:
- Tanpa AI, bot dulu diam. Sekarang pesan yang tidak terjawab mendapat "Pesan saat tidak ada jawaban" dan tim Anda mendapat tiket. Ubah teksnya di Pengaturan, bagian SapaBot.
- Saat batas biaya AI tercapai, Anda bisa memilih memakai model hemat atau menghentikan AI.
- Kotak Masuk menandai balasan otomatis dan menunjukkan kalau pengirimannya gagal.
- Kalau tombol menu di Telegram tidak bereaksi, buka Koneksi Kanal. Petunjuknya muncul di sana.
