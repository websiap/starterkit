## 0.7.0
Unduh backup dulu sebelum memperbarui. Versi ini tidak mengubah susunan database, tetapi setelah Anda memakai jenis isian baru, jangan kembali ke versi sebelumnya: versi lama tidak mengenalinya.
- Jenis isian baru: "Galeri" (beberapa gambar berurutan), "Daftar berbaris" (misalnya varian produk, tiap baris punya isian sendiri), "Kelompok isian", "Ambil beberapa dari konten lain", "Tautan", dan "Email".
- Di formulir isi, baris, gambar, dan pilihan bisa ditambah dan diurutkan. Setelah menghapus ada tombol "Urungkan" sampai halaman disimpan.
- Paling banyak 100 baris, gambar, atau pilihan per daftar, dan 20 isian di dalam satu kelompok atau baris.
- Isian baru tampil di halaman yang tampilannya belum Anda ubah. Yang tidak dicentang "Tampilkan di situs" tetap tidak terlihat pengunjung, juga di dalam baris.
- Mengubah atau menghapus isian di dalam baris juga lewat ringkasan yang menyebut isi dan barisnya. Anda hanya ditanya untuk nilai yang tidak bisa diubah otomatis.
- Foto besar diperkecil (sisi terpanjang 1.600 piksel) sebelum diunggah. Gambar transparan tetap transparan, dan GIF bergerak tidak diubah.
- Diperbaiki: jawaban untuk isian angka di dialog simpan jenis konten sekarang diterima.
- Jenis konten, isi, alamat, dan tampilan yang sudah ada tidak berubah saat diperbarui.

## 0.6.0
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke versi sebelumnya.
- Menu baru "Jenis konten": buat jenis konten sendiri, misalnya Produk, Testimoni, atau Acara, dari contoh atau dari kosong, tanpa kode. Isiannya bisa diberi teks bantuan, dan bisa ditampilkan hanya bila isian lain dipilih.
- Angka bisa ditampilkan sebagai rupiah, misalnya "Rp 85.000".
- Mengubah jenis yang sudah terisi aman: sebelum disimpan, layar menyebut apa yang berubah atau hilang, menurut judul isinya. Anda hanya ditanya untuk nilai yang tidak bisa diubah otomatis. Satu kali simpan mencakup sampai 1.000 isi.
- Jenis baru bisa langsung punya halaman daftar dan halaman tiap isi, dengan pratinjau dan tombol untuk menambahkannya ke menu. Bila alamatnya diganti, alamat lama diarahkan ke yang baru.
- Artikel, Halaman, dan Kategori bisa ditambah isian baru.
- Jenis konten buatan Anda bisa dihapus setelah tidak dipakai. Gambar di Media tidak ikut terhapus.
- Memulihkan versi lama dari riwayat menyebut isian yang sudah tidak cocok dengan formulir sekarang.
- Tautan "← Semua catatan" di halaman artikel kini menuju daftar artikel, bila tampilan halaman itu belum Anda ubah.
- Menu samping disusun ulang. Layar impor lewat JSON sekarang bernama "Impor & ekspor jenis" di Mode lanjutan.
- Selain tautan itu, jenis konten, alamat, dan tampilan Anda tidak berubah saat diperbarui.

## 0.5.0
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke versi sebelumnya.
- Menu baru "Tampilan situs": atur menu atas dan bawah, pilih beranda (daftar artikel atau salah satu halaman), dan ubah warna, jenis huruf, tulisan di bagian bawah, kontak, serta media sosial. Logo diambil dari "Logo & aplikasi". Menu, beranda, dan tampilan tidak berubah sebelum Anda menyimpan.
- Tautan "Kelola konten" tidak lagi tampil di situs.
- Zona waktu tanggal terbit (WIB, WITA, atau WIT) bisa dipilih di Pengaturan.
- Di editor ada bagian "Di mesin pencari": keterangan singkat, gambar saat tautan dibagikan, dan pilihan menyembunyikan halaman dari mesin pencari.
- Situs sekarang punya peta situs, umpan artikel (RSS), dan robots.txt.
- Setiap kategori punya halaman berisi artikelnya di /kategori/nama-kategori, dan nama kategori pada artikel mengarah ke sana. Bila alamat /kategori sudah Anda pakai, tidak ada yang diubah.
- Daftar artikel yang panjang dibagi per halaman, dengan tautan "Sebelumnya" dan "Berikutnya".
- Bila alamat artikel atau halaman diubah, alamat lama otomatis mengarah ke yang baru. Ini berlaku untuk perubahan setelah pembaruan ini.

## 0.4.0
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke versi sebelumnya.
- Tulis isi artikel seperti di pengolah kata: judul, tebal, miring, daftar, kutipan, tautan, dan tabel, tanpa kode. Tulisan lama tidak berubah bila tidak Anda ubah.
- Gambar dari pustaka media bisa disisipkan di tengah tulisan, dengan keterangan gambar.
- Tombol "Terbitkan" sekarang menyimpan sekaligus menerbitkan. Bila ada isian yang salah, tidak ada yang berubah.
- "Pratinjau" menampilkan draf seperti yang akan dilihat pengunjung, hanya untuk admin. "Lihat di situs" membuka halaman yang sudah terbit.
- Bila orang lain menyimpan lebih dulu, Anda memilih: menyimpan versi Anda, memakai versi mereka, atau kembali mengedit. Keduanya tetap ada di riwayat.
- Riwayat menampilkan tanggal dan jam.
- Pesan menyebut judul konten dan nama isian, bukan nomor atau istilah teknis. Misalnya saat kategori tidak bisa dihapus karena masih dipakai.
- Menu lebih sederhana dan memuat semua jenis konten. Layar "Tipe konten", "Template", dan "Migrasi skema" sekarang tersembunyi. Bila Anda memakainya, nyalakan "Mode lanjutan" di halaman Pengaturan.

## 0.3.0
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke versi sebelumnya.
- Tanggal terbit sekarang tetap sejak pertama kali diterbitkan. Memperbaiki salah ketik lalu menerbitkan lagi tidak lagi memindahkan artikel lama ke atas daftar. Tanggal itu juga bisa ditampilkan di halaman lewat template.
- Setiap halaman publik sekarang punya judul sendiri, di tab browser maupun untuk mesin pencari: judul artikel atau halaman diikuti nama situs. Halaman daftar memakai nama jenis kontennya, dan beranda cukup nama situs.
- Situs dan pustaka media jauh lebih ringan saat artikel dan gambar sudah banyak, sehingga lebih hemat kuota gratis Cloudflare.
- Pengunjung bisa melihat perubahan Anda paling lambat 1 menit kemudian. Selama Anda masuk, Anda selalu melihat yang terbaru.
- Alamat halaman sekarang terlindungi: alamat lain yang akan menutupi sebuah halaman ditolak, dengan pesan yang menyebut halamannya.
- Pola alamat /:slug tanpa awalan tidak bisa lagi ditambahkan berdampingan dengan halaman, karena bisa bentrok. Pakai awalan, misalnya /produk/:slug.
- Alamat yang sudah Anda pasang sebelumnya tetap berjalan seperti biasa.
- Di halaman Logo & aplikasi, berkas bisa diseret ke kotak unggah atau dipilih dari perangkat, dengan pratinjau gambar sebelum disimpan.
- Di ponsel, daftar pengguna dan tabel backup lebih mudah dibaca, dan judul jendela tidak lagi tertutup tombol tutup.
- Halaman admin lebih cepat dibuka pada kunjungan berikutnya.

## 0.2.3
- Halaman publik sekarang memuat huruf langsung dari aplikasi, bukan dari Google. Alamat pengunjung tidak lagi dikirim ke Google saat membuka situs.
- Panduan pemasangan MCP untuk Cursor sekarang tampil dengan nama Grok Build (dulu Cursor).
- Halaman admin dengan konten lebar tidak lagi melebar keluar layar.
- Garis batas kolom isian, tombol, dan tombol geser yang mati di halaman masuk dan admin sekarang lebih jelas terlihat.

## 0.2.2
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.2.1.
- Orang lain tidak bisa lagi mengunci akun Anda dengan mengetik kata sandi salah berkali-kali.
- Menambah admin, menjadikan seseorang admin, atau mengganti kata sandi admin lain sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin.
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan. Token untuk aplikasi AI bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca. Tombol "Buat token" muncul setelah admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Admin bisa mengatur nama tampilan pengguna di halaman Pengguna. Jika pengguna hanya boleh masuk lewat Google, admin tetap bisa menambah pengguna baru dengan alamat email Google mereka.
- Halaman Backup sekarang mengingatkan bahwa foto dan file tidak ikut di dalam file backup.
- Bagian baru di Pengaturan: Email (SMTP), untuk menyimpan server email dan mengirim email tes. Ruang sendiri belum mengirim email otomatis.
- Pencarian dan filter di tabel tidak lagi kacau saat mengetik cepat.
- Di ponsel, menu langsung tertutup setelah dipilih. Pesan saat internet bermasalah juga lebih mudah dipahami.
