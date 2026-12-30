Catatan rilis untuk katalog installer. Satu bagian per versi, terbaru di atas, teks biasa tanpa HTML atau format Markdown.

## 0.1.1
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.0.
- Keamanan akun: orang lain tidak bisa lagi mengunci akun pemilik hanya karena mengetik kata sandi salah berkali-kali.
- Pengaman admin: saat menambah admin, menjadikan seseorang admin, mengganti kata sandi admin, atau mematikan aturan ini, admin wajib mengisi kata sandinya. Salah kata sandi saat ganti sandi di Profil kini dibatasi di perangkat itu.
- Asisten AI (MCP): admin bisa mengizinkan Coding agent di Pengaturan lalu Akses MCP. Halaman Koneksi MCP memuat panduan pemasangan untuk aplikasi yang diizinkan, termasuk Claude Code, Codex, dan Cursor. Nama Claude Code dan Codex tampil jelas di halaman persetujuan dan daftar koneksi. Jika Coding agent diizinkan, pengguna bisa membuat token akses manual bernama (7, 30, atau 90 hari; 1 tahun untuk hanya baca).
- Pengguna: admin bisa mengubah nama tampilan lewat menu aksi. Saat menambah akun, pilihan peran tampil sebelum kata sandi sementara. Jika mode masuk hanya Google dipilih, admin bisa menambah akun baru lewat email Google-nya.
- Backup: halaman Backup mengingatkan bahwa foto dan file unggahan tidak ikut di file backup. Catatan teknis dirapikan di bagian Detail teknis.
- Pendaftaran publik: pengaturan yang disembunyikan kini selalu terkunci tertutup. Panduan login Google tidak lagi menyarankan menyalakannya.
- Email: bagian Email (SMTP) hadir di Pengaturan untuk menyimpan server email dan mengirim email tes. Blog belum mengirim email otomatis.
- Perbaikan lainnya: halaman statis dikenali pemeriksa tautan dan mesin pencari. Pencarian dan filter tabel tidak lagi menghapus spasi atau saling menimpa. Menu samping ponsel dan laci Lainnya menutup saat tautan dipilih. Notifikasi pindah ke kanan atas. Font admin dimuat dari aplikasi sendiri. Pesan gangguan jaringan kini berbahasa Indonesia.
