What changed per version, for the people who use the app (shown by the installer). Newest first.

## 0.1.9
Perbaikan teks izin dan panduan aplikasi AI serta tampilan halaman. Izin asisten AI itu sendiri tidak berubah.

- Teks di halaman izin aplikasi AI sebelumnya salah menyebut bahwa asisten bisa menghapus ruang dan dokumen, dan belum menyebut Daftar Tolak atau penggantian memori lama. Sekarang dijelaskan dengan benar: izin baca mencakup membaca dan mencari memori, ruang, dokumen, graf & relasi, serta jumlah Daftar Tolak; izin tulis mencakup menyimpan, mengubah, menautkan (bisa menggantikan memori lama), dan menghapus permanen memori, menambah atau menghapus Daftar Tolak, membuat ruang, serta membuat atau mengganti seluruh isi dokumen. Asisten tidak bisa mengubah atau menghapus ruang, menghapus dokumen, atau menghapus relasi.
- Panduan menghubungkan Claude, ChatGPT, dan Claude Code di kartu awal halaman Memori diperbarui sesuai menu terbaru, dengan petunjuk ke halaman Koneksi MCP dan tombol "Buat token".
- Panduan di Pengaturan, bagian Akses MCP, tidak lagi menyebut fitur catatan yang tidak dipakai di aplikasi ini.
- Halaman yang lebar tidak lagi bisa digeser ke samping.

## 0.1.8
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.7.

Memori, ruang, dokumen, relasi, Daftar Tolak, dan kunci API Anda tidak berubah. Koneksi MCP yang sudah aktif tetap bisa dipakai.

- Menambah admin, menjadikan seseorang admin, dan mengganti kata sandi admin di halaman Pengguna sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin. Aturan ini bisa dimatikan di Pengaturan, bagian Akun & Login.
- Salah mengisi kata sandi lama berkali-kali saat menggantinya sekarang dibatasi.
- Pencarian dan filter di halaman Memori dan Pengguna tidak lagi saling membatalkan saat diubah dengan cepat. Tombol "Atur ulang" juga membersihkan teks pencarian yang belum selesai dikirim.

Kalau Anda menghubungkan aplikasi AI:
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan admin.
- Token bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca.
- Tombol "Buat token" muncul setelah admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Claude Code dan Codex sekarang tampil dengan namanya sendiri di daftar koneksi.

## 0.1.7
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu dari menu Backup.

- Kata sandi dan PIN dalam kalimat biasa kini ikut disamarkan, misalnya "Kata sandi wifi rumah adalah ...". Berlaku untuk catatan, dokumen, ruang, impor, dan catatan dari asisten AI. Aplikasi memberi tahu Anda jika ada yang disamarkan.
- Tidak semua kata sandi bisa dikenali. Sebaiknya jangan menyimpan kata sandi di Memokit.
- Mematikan "Pencarian semantik (menurut arti)" di Pengaturan kini juga mengosongkan indeks pencarian di akun Cloudflare Anda. Ini berjalan sendiri, sedikit demi sedikit. Catatan dan dokumen Anda tetap ada. Jika dinyalakan lagi, indeks diisi ulang.
- Menu Perawatan menunjukkan apakah indeks sedang dikosongkan atau sudah kosong.
- Bentuk huruf kini diambil dari aplikasi Anda sendiri, bukan dari Google.
- Jika login hanya lewat Google, admin bisa menambah orang dengan email Google-nya di menu Pengguna.
- Di HP, menu samping menutup sendiri setelah Anda memilih halaman.

Yang perlu Anda lakukan:
- Catatan lama tidak diubah. Cari "kata sandi", "password", dan "PIN" di Memokit, lalu hapus kata sandi yang masih terlihat.
- Jika pencarian semantik sudah Anda matikan sebelumnya, indeks lamanya dikosongkan otomatis, paling lambat sekitar sehari setelah memperbarui. Periksa di menu Perawatan.
