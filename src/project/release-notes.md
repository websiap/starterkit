Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.4.6
Laporan dan halaman Backup kini nyaman dibuka di HP.
- Total tiap laporan tampil paling atas di layar HP, lengkap dengan rupiahnya.
- Laporan tiket, jadwal, promo, acara, check-in, dan pajak tampil sebagai kartu. Status jadwal yang dibatalkan langsung terlihat.
- Laporan harian dan pendapatan tetap berupa tabel dengan kolom tanggal tetap saat digeser.
- Di halaman Backup, daftar tabel database tidak lagi bergeser ke samping di HP.

## 0.4.5
Daftar kini nyaman dibuka di HP, dan tampilan tombol serta kolom isian lebih jelas.
- Di halaman Peserta, setiap peserta tampil sebagai kartu. Status check-in langsung terlihat di kanan atas.
- Di halaman Pesanan, setiap pesanan tampil sebagai kartu. Nama panjang, jumlah, dan status terbaca tanpa geser ke samping.
- Di halaman Kode promo, rincian pindah ke bawah nama kode di layar HP. Semua aksi tetap ada di tombol menu.
- Tombol dan kolom isian lebih mudah disentuh di HP, dengan garis batas yang lebih tegas.
- Pesan kosong dan galat di tabel tidak lagi terpotong di layar kecil.
- Halaman Dasbor dan Pengaturan acara tidak lagi bergeser ke samping di HP.

## 0.4.4
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.4.3.

Acara, pesanan, tiket, kode QR, pembayaran, dan pengaturan Anda tidak berubah. Tiket yang sudah diterbitkan tetap berlaku untuk check-in.

- Menambah Pengelola, menjadikan Petugas sebagai Pengelola, dan mengganti kata sandi Pengelola di halaman Pengguna sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun Pengelola. Aturan ini bisa dimatikan di Pengaturan, bagian Akun & Login.
- Salah mengisi kata sandi lama berkali-kali saat menggantinya sekarang dibatasi.
- Pencarian dan filter di halaman Pesanan, Peserta, dan Pengguna tidak lagi saling membatalkan saat diubah dengan cepat.

Kalau Anda menghubungkan aplikasi AI:
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan Pengelola.
- Token bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca.
- Tombol "Buat token" muncul setelah Pengelola mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Claude Code dan Codex sekarang tampil dengan namanya sendiri di halaman izin dan daftar koneksi.
- Aplikasi AI yang terhubung hanya bisa membaca profil akun Anda. Data acara, pesanan, dan pembeli belum bisa dibaca atau diubah dari sana.

## 0.4.3
- Petugas yang membuka tiket kini hanya melihat isinya. Dulu ada tombol "Simpan" yang selalu ditolak. Di "Pengaturan acara", Petugas juga tidak bisa lagi membuka pilihan kategori, zona waktu, dan lokasi. Dulu bisa dibuka, tetapi tidak pernah tersimpan.
- Isian yang belum disimpan tidak lagi hilang diam-diam. Di semua halaman acara, "Lokasi", dan "Pajak & biaya", aplikasi bertanya dulu kalau Anda menutup isian, menekan tombol kembali, membuka halaman lain, atau menutup tab.
- Di "Pengaturan acara", menyimpan satu bagian dulu menghapus isian di bagian lain yang belum disimpan. Sekarang isian itu tetap ada.
- Menyimpan jawaban pendaftaran seorang peserta dulu ikut menyimpan perubahan lain di data peserta itu. Sekarang hanya jawabannya yang disimpan.

## 0.4.2
Beberapa tombol dan tautan untuk Pengelola dulu berakhir di tulisan "Halaman belum bisa dimuat." Sekarang semuanya membuka halaman yang benar:

- Di Dasbor saat Anda belum punya acara: tombol "Atur" pada "Lengkapi profil penyelenggara" dan "Siapkan pembayaran".
- Di Template email sebuah acara: "template semua acara" dan "Atur SMTP di Pengaturan".
- Saat membuat atau mengubah tiket, di bagian "Pajak & biaya", selama Anda belum punya pajak atau biaya: "Penjualan › Pajak & biaya".

Petugas tidak lagi melihat tautan ke pengaturan pajak dan biaya di tiket, karena halaman itu hanya untuk Pengelola.

## 0.4.1
Permintaan refund kini lebih mudah terlihat.

- Dasbor menampilkan "Perlu refund": jumlah pesanan yang uangnya belum Anda kembalikan, dan total uangnya. Tekan nama acaranya untuk melihat daftarnya. Dasbor tiap acara menampilkannya juga. Hanya Pengelola yang melihatnya.
- Anda mendapat email saat pembeli menekan "Tidak bisa hadir" dan uangnya perlu dikembalikan. Isinya nama acara, nomor pesanan, nama pembeli, jumlah uang, dan tautan ke pesanannya. Nomor rekening pembeli tidak ditulis di email. Anda melihatnya di aplikasi setelah masuk.
- Kalau banyak permintaan datang berdekatan, emailnya digabung: paling banyak satu per jam.
- Di layar laptop yang pendek dan di HP, tombol saat mengubah jadwal atau membatalkan acara kini selalu terlihat.
- Begitu juga tombol "Tidak bisa hadir" untuk pembeli, dan menu acara di HP kini menampilkan "Dasbor".

Email itu hanya terkirim kalau pengiriman email (SMTP) sudah Anda nyalakan. Tujuannya alamat email di Pengaturan, bagian Penyelenggara, kolom Kontak. Kalau di sana belum ada alamat email, tujuannya email Google milik Pengelola yang masuk dengan Google. Kalau keduanya tidak ada, lihat saja dasbor. Kontak itu juga tampil di halaman depan situs, jadi isi dengan alamat yang boleh dilihat pembeli.

## 0.4.0
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu dari menu Backup.

Jadwal acara yang tiketnya sudah terjual kini bisa diubah dengan aman:
- Sebelum disimpan, Anda melihat berapa pesanan dan peserta yang ikut pindah, lalu menulis alasannya.
- Pembeli mendapat email berisi jadwal lama, jadwal baru, dan alasannya. Halaman pesanan dan tiket juga menampilkan "Jadwal berubah". Tiket dan kode QR tetap berlaku.
- Pembeli yang tidak bisa hadir menekan "Tidak bisa hadir" di halaman pesanan, lalu mengisi rekening tujuan. Tiketnya bisa dijual lagi. Uangnya Anda kembalikan sendiri, lalu tekan "Catat refund" di pesanannya.
- Pembeli yang tidak bisa dikirimi email muncul di dasbor acara, dengan pesan WhatsApp yang siap dikirim. Beri centang "Sudah dihubungi" supaya tim Anda tahu siapa yang belum.

Acara juga bisa dibatalkan. Untuk acara sekali jalan, buka "Pengaturan acara", lalu tekan "Batalkan acara" di bagian bawah. Untuk acara berulang, batalkan tanggalnya di Jadwal.
- Pesanan yang sudah dibayar menjadi "Perlu refund", yang lain dibatalkan. Pembeli diberi tahu, lengkap dengan alasannya.
- Halaman acara sekali jalan menyebutkan bahwa acaranya dibatalkan.
- Penjualan bisa dibuka lagi, tetapi pesanan yang batal tidak kembali.
- Tanggal yang Anda batalkan sebelum versi ini tidak berubah sendiri. Kalau pesanannya masih aktif, buka lagi tanggal itu, lalu batalkan sekali lagi.

Isi ketiga email baru bisa diubah di tempat yang sama dengan email lainnya.

Kalau tim Anda memakai mode login "Google-only untuk pengguna": Petugas kini bisa ditambahkan tanpa mengubah mode login. Buka menu Pengguna, tekan "Tambah pengguna", lalu tulis email Google orangnya. Yang bisa dipakai: alamat @gmail.com, atau email kantor atau sekolah yang dikelola Google.

- Pendaftaran tetap tertutup, juga setelah backup lama dipulihkan.
- Petunjuk di aplikasi tidak lagi menyuruh menyalakan "Pendaftaran publik".

## 0.3.3
Aplikasi ini sekarang bernama GelarEvent. Dulu namanya Acara. Tidak ada yang pindah atau hilang: alamat, akun, acara, pesanan, tiket, dan semua tautan tetap sama, dan Anda tidak perlu masuk lagi. Nama dan logo yang sudah Anda pasang sendiri tidak berubah.

Kalau Anda belum memasang nama sendiri, halaman depan dan email pesanan kini memakai nama GelarEvent. Untuk menggantinya, buka Pengaturan dan isi "Nama situs".

## 0.3.2
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

Penting: orang luar tidak bisa lagi mendaftar sendiri menjadi Petugas. Dulu ada pengaturan "Pendaftaran publik", yang awalnya mati. Kalau pengaturan itu menyala, siapa pun yang mendaftar bisa melihat semua pesanan dan peserta, termasuk email dan nomornya. Sekarang pengaturan itu dihapus dan pendaftaran selalu tertutup. Hanya admin yang bisa menambah akun tim.

Yang perlu Anda lakukan: kalau "Pendaftaran publik" pernah menyala, buka menu Pengguna dan periksa daftar akun. Akun yang sudah ada tidak dihapus otomatis. Nonaktifkan akun yang tidak Anda kenal.

Kalau tim Anda memakai mode login "Google-only untuk pengguna": Petugas baru tidak bisa lagi ditambahkan di mode itu, jadi buka Pengaturan, ubah "Mode login" ke "Password dan Google (opsional)", lalu buat akunnya di menu Pengguna.

- Harga "Mulai Rp..." di halaman depan kini hanya dihitung dari tiket yang masih bisa dibeli, bukan dari barang seperti kaos.
- Halaman backup kini menjelaskan bahwa gambar tidak ikut di dalam file.

## 0.3.1
- Halaman acara dan sisa tiket tetap ringan walau banyak yang membukanya.

## 0.3.0
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Kirim email pesanan ke pemesan lewat server email Anda sendiri. Isi emailnya bisa diubah.
- Tambah banyak peserta sekaligus dari daftar nama.
- Menu dikelompokkan supaya lebih mudah dicari.

## 0.2.0
- Atur tampilan tiket untuk tiap acara: logo, warna, tanggal, dan catatan.
- Admin bisa mengisi nama tampilan untuk akun tim.
- Tampilan di HP lebih nyaman disentuh.

## 0.1.1
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Pasang logo dan ikon Anda sendiri.
- Aplikasi bisa dipasang di layar utama HP lewat menu "Pasang aplikasi".
- Admin yang lupa kata sandi bisa dipulihkan dengan kode sekali pakai.
- Akun tim tidak lagi terkunci karena orang lain salah memasukkan kata sandi.
- Tim bisa masuk dengan akun Google, kalau Anda menyalakannya.
- Asisten AI bisa disambungkan ke akun Anda. Awalnya mati, dan data acara tidak ikut.

## 0.1.0
Versi pertama.

- Halaman acara dengan tiket gratis, berbayar, atau donasi.
- Jadwal sekali atau berulang.
- Pemesanan tanpa akun, dengan transfer bank yang Anda periksa sendiri.
- Tiket dengan kode QR, dan pemeriksaan tiket di pintu masuk.
- Pertanyaan pendaftaran, kode promo, pajak, dan biaya.
- Laporan penjualan dan kehadiran dengan unduhan data.
