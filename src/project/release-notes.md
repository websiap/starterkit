Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.2.6
- Daftar kampanye di panel admin kini menampilkan dana terkumpul untuk setiap kampanye.
- Kampanye bertarget juga menampilkan persentase asli dan bilah progres di tabel maupun kartu HP.
- Kampanye tanpa target hanya menampilkan jumlah terkumpul, dan yang belum punya donasi lunas tampil Rp 0.
- Angka ini mengikuti halaman kampanye publik dan terpisah per mata uang (IDR dan MYR).

## 0.2.5
- Daftar kampanye di HP sekarang tampil sebagai kartu. Nama, kategori, status, target, dan batas waktu terlihat sekaligus.
- Daftar rekening di halaman Pembayaran juga tampil sebagai kartu di HP. Nomor rekening tidak terpotong dan halaman tidak lagi bergeser ke samping.
- Tabel Laporan menjaga kolom pertama tetap di kiri saat digeser ke samping di HP, jadi angka donasi tetap mudah dibandingkan.
- Daftar Pengguna dan rincian tabel Backup di HP kini lebih rapi dan tidak melebar keluar layar.
- Kotak unggah logo dan ikon di halaman Logo & aplikasi kini mendukung tarik-lepas dan pratinjau file.
- Tombol dan isian di layar sentuh lebih besar dan lebih mudah ditekan.

## 0.2.4
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.2.3.
- Menambah Admin, menjadikan akun lain Admin, atau mengganti kata sandi Admin di halaman Pengguna sekarang meminta kata sandi Anda sendiri. Begitu juga saat mematikan aturan ini di Pengaturan. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun Admin.
- Salah memasukkan kata sandi lama saat menggantinya sekarang dibatasi.
- Jika CS hanya boleh masuk lewat Google, Admin tetap bisa menambah akun baru di halaman Pengguna dengan alamat email Google mereka. Panduan login Google di Pengaturan juga tidak lagi menyuruh menyalakan Pendaftaran publik.
- Halaman Backup sekarang mengingatkan bahwa foto dan file tidak ikut di dalam file backup. Simpan juga file aslinya.
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan. Token untuk aplikasi AI bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca. Tombol "Buat token" muncul setelah Admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Pencarian dan filter di tabel Pengguna dan Kampanye tidak lagi kacau saat diubah dengan cepat.

## 0.2.3
Aplikasi ini sekarang bernama RuangDerma. Dulu namanya Donasi. Tidak ada yang pindah atau hilang: alamat, akun, kampanye, donasi, kuitansi, dan semua tautan tetap sama, dan Anda tidak perlu masuk lagi. Nama dan logo yang sudah Anda pasang sendiri tidak berubah.

Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

Penting: orang luar tidak bisa lagi mendaftar sendiri menjadi anggota tim. Dulu ada pengaturan "Pendaftaran publik". Kalau pengaturan itu menyala, siapa pun yang mendaftar bisa melihat data donatur dan menandai donasi lunas. Sekarang pengaturan itu dihapus dan pendaftaran selalu tertutup. Hanya admin yang bisa menambah akun tim.

Yang perlu Anda lakukan: kalau "Pendaftaran publik" pernah menyala, buka menu Pengguna dan periksa daftar akun. Akun yang sudah ada tidak dihapus otomatis. Nonaktifkan akun yang tidak Anda kenal.

- Menu Bagikan di laptop kini mengirim alamat lengkap kampanye, jadi tautan di WhatsApp, Facebook, Telegram, dan email bisa dibuka.
- Kode QR di kuitansi dan unduhan Excel kini dibuat tanpa mengambil program dari situs lain.

## 0.2.2
- Halaman kampanye dan daftar donatur tetap ringan walau banyak yang membukanya.
- Admin bisa mengisi nama tampilan untuk akun tim.
- Tampilan di HP lebih nyaman disentuh.

## 0.2.1
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Admin bisa menyambungkan server email sendiri dan mengirim email uji. Donatur belum dikirimi email.
- Akun tim tidak lagi terkunci karena orang lain salah memasukkan kata sandi.
- Halaman masuk, backup, dan pengaturan lebih rapi.

## 0.2.0
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Pasang logo dan ikon lembaga Anda sendiri.
- Aplikasi bisa dipasang di layar utama HP lewat menu "Pasang aplikasi".
- Admin yang lupa kata sandi bisa dipulihkan dengan kode sekali pakai.
- Asisten AI bisa disambungkan ke akun Anda. Awalnya mati, dan data donasi tidak ikut.
- Aplikasi memberi tahu saat ada versi baru.

## 0.1.0
Versi pertama.

- Halaman kampanye dengan cerita, kabar, target, dan delapan bentuk formulir donasi.
- Donasi tanpa akun lewat transfer bank, dengan kode unik.
- Bukti transfer dari donatur, yang dicocokkan tim Anda.
- Kuitansi yang bisa dicetak.
- Daftar donatur dan doa, dengan pilihan anonim.
- Laporan donasi dengan unduhan Excel.
