Release notes for shop owners, newest first (rules: `scripts/lib/release-notes.ts`).

## 0.5.1
Tampilan tabel admin di ponsel kini tampil sebagai kartu tanpa geser ke samping.
- Order, Produk, Pelanggan, Diskon, Kelola Stok, Riwayat Stok, PO List, dan Riwayat Email mudah dibaca di layar kecil.
- Nama panjang, email, dan tanggal turun baris, jadi tidak terpotong.
- Pilihan massal dan tombol aksi di Order tetap berjalan di ponsel.
- Tombol Tambah dan Setel di Kelola Stok tersusun di bawah info stok.
- Area sentuh tombol lebih lega, garis tepi isian lebih tegas, dan pesan kosong di tabel tidak terpotong.
- Halaman Logo & aplikasi memakai kotak unggah file baru.
- Nilai penjualan per produk di Laporan Penjualan tidak lagi terpotong di ponsel.

## 0.5.0
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.4.0.
Program Afiliasi membantu orang lain mempromosikan toko Anda dan mendapat komisi dari pesanan berhasil. Awalnya mati; nyalakan di Apps > Afiliasi. Kalau dibiarkan mati, toko tidak berubah.
- Atur komisi per pesanan, masa berlaku tautan (bawaan 30 hari), pembayaran minimal, tanggal pencairan, serta syarat afiliasi. Perubahan syarat membuat versi baru; versi lama yang disetujui anggota tetap tersimpan.
- Pelanggan bisa mendaftar di halaman pendaftaran afiliasi atau dijadikan afiliasi dari detail pelanggan di admin. Kode unik afiliasi tidak bisa dipakai ulang.
- Pelacakan lewat parameter tautan (dihapus dari alamat sebelum tag iklan berjalan) atau kupon afiliasi (misalnya HEMAT-KODE). Pesanan PO List dan pembelian sendiri tidak menghasilkan komisi.
- Komisi mengikuti nilai bersih pesanan (refund menurunkan komisi). Staf bisa menolak komisi yang belum siap atau menyesuaikan lewat Ubah Komisi dengan alasan.
- Di Pelanggan > Afiliasi, tab Pencairan menampilkan komisi siap bayar dari bulan sebelumnya. Staf menandai transfer (kolom Potongan pajak opsional, tidak dihitung otomatis) atau memasukkannya ke Saldo Pelanggan.
- Di /akun/afiliasi, afiliasi melihat kode, pembuat tautan, kupon, komisi, penyesuaian, dan pencairan tanpa data pembeli, nomor pesanan, atau produk.
- Tersedia ekspor Transaksi Afiliasi dan Pencairan Afiliasi (khusus izin Cairkan komisi) serta 4 email afiliasi termasuk Komisi Dicairkan (batal pencairan tidak mengirim email).
- Hak Akses menambah izin lihat afiliasi, atur afiliasi, dan cairkan komisi. Staf terbatas tidak otomatis mendapat izin baru.
- Belum dicoba di toko sungguhan: email afiliasi ke kotak masuk asli, pencairan nyata ke bank/Saldo, dan iPhone asli.

## 0.4.0
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.3.1.
Saldo Pelanggan dan penukaran poin ke saldo membantu pelanggan menyimpan kredit belanja di akunnya. Awalnya mati; nyalakan di Apps > Saldo Pelanggan kalau ingin memakainya. Kalau dibiarkan mati, toko Anda tidak berubah.
- Saldo hanya untuk pelanggan yang bisa login. Pelanggan tidak bisa membeli saldo (top up) atau mencairkannya ke uang tunai.
- Saldo punya masa berlaku (bawaan 12 bulan, bisa diatur 1–60 bulan). Setiap saldo baru yang masuk memperpanjang tanggal berlakunya. Saat dimatikan, masa berlaku dijeda; saat dinyalakan lagi, saldo yang ada mendapat minimal 30 hari tambahan.
- Saat checkout, pelanggan bisa membayar sebagian atau seluruh pesanan dengan saldo. Jika masih ada sisa, halaman invoice, cetak, email, dan WhatsApp menampilkan Sisa bayar.
- Pengembalian uang (refund) dari pesanan yang memakai saldo mengembalikan saldo lebih dulu, lalu sisanya dalam bentuk uang. Dialog refund menampilkan jumlah yang perlu Anda transfer.
- Ubah metode bayar, ubah total, edit pesanan, dan isi ongkir tetap menjaga saldo yang dipakai pesanan.
- Di Apps > Poin Loyalitas, pilih poin dipakai untuk Hadiah, Saldo, atau keduanya. Mode Saldo saja menyediakan pilihan Langsung jadi saldo (dengan konfirmasi sebelum mengubah poin yang masih menunggu).
- Jika pesanan direfund setelah poin menjadi saldo, yang dikurangi adalah poinnya, bukan saldo pelanggan.
- Laporan penjualan, Home, dan ekspor pesanan tetap mencatat nilai penuh pesanan, ditambah catatan saldo yang dipakai.
- Dua email saldo baru: Saldo Bertambah (awalnya mati) dan Saldo Akan Hangus (awalnya menyala). Email terkirim setelah email toko aktif.
- Hak Akses menambah izin lihat, ubah, dan kelola Saldo Pelanggan. Staf terbatas tidak otomatis mendapat izin baru.
- Belum pernah dicoba di toko sungguhan: email saldo ke kotak masuk asli, callback Duitku untuk pesanan campuran, dan tampilan di iPhone asli.

## 0.3.1
Perbaikan kecepatan, poin di bulan Januari, dan hak akses staf.
- Daftar Order di admin jauh lebih ringan dan cepat dibuka untuk toko dengan ribuan sampai puluhan ribu pesanan, termasuk setelah toko sempat sepi.
- Di /akun/poin pada bulan Januari, jadwal dan tombol hadiah kini selalu sesuai dengan sisa batas penukaran tahun yang berlaku.
- Kalau batas penukaran tahun ini sudah habis, /akun/poin memberi tahu tanggal kamu bisa menukar lagi jika ada jadwal berikutnya.
- Di Hak Akses, mencentang "Ubah poin pelanggan" otomatis ikut mencentang "Lihat pelanggan", dan izin yang masih dipakai oleh izin lain tidak bisa dilepas sebelum izin pemakainya dimatikan.
- Halaman admin yang tidak boleh dibuka staf kini langsung menampilkan pesan tidak punya akses tanpa memunculkan tabel kosong atau filter.
- Tautan ke halaman lain di admin hanya muncul kalau staf tersebut memang boleh membukanya.
- Pilihan "Tetap bisa dibeli walau stok habis (Default)" dihapus dari Pengaturan > General karena sebelumnya tidak berpengaruh. Pilihan per produk tetap ada dan produk yang sudah ada tidak berubah.

## 0.3.0
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.2.0.
Poin Loyalitas membantu pelanggan kembali belanja: mereka mengumpulkan poin dari pesanan dan menukarnya dengan hadiah. Awalnya mati; nyalakan di Apps > Poin Loyalitas kalau ingin memakainya. Kalau dibiarkan mati, toko Anda tidak berubah.
- Atur penerima poin: semua pelanggan yang punya akun, atau grup reseller pilihan.
- Atur belanja untuk 1 poin dan kapan poin bisa dipakai: setelah pesanan sampai atau begitu dibayar.
- Pilih masa berlaku poin: per tahun atau tidak hangus.
- Hitung pesanan mulai hari ini atau sejak 1 Januari. Kalau pesanan lama sangat banyak, hitungannya berjalan beberapa hari sampai selesai.
- Buat hadiah tanpa data tambahan, dengan nomor rekening, atau dengan alamat kirim. Toko tidak meminta foto KTP atau KK.
- Atur jadwal penukaran: kapan saja, atau pada tanggal tertentu dengan batas berapa kali per pelanggan.
- Pelanggan melihat poin, hadiah, jadwal, dan riwayat penukaran di /akun/poin (tautan ada di /akun).
- Staf mengurus permintaan hadiah di Pelanggan > Penukaran Hadiah.
- Nomor rekening lengkap dan alamat hanya tampil untuk staf dengan izin Proses penukaran hadiah di Hak Akses. Staf terbatas tidak otomatis mendapat izin baru.
- Ada 5 email poin baru: pengingat sebelum poin hangus, disetujui, ditolak, selesai, dan kabar permintaan baru untuk staf. Email baru terkirim setelah email toko diaktifkan.
- Untuk semua toko: halaman Home di admin lebih ringan untuk toko dengan banyak pesanan.
- Pesanan berstatus Refund Ditolak kini bisa dikemas, dikirim, dan masuk tab Berhasil. Untuk produk digital, file tetap bisa diunduh dan dikirim ulang.
- Perbaikan keamanan pada tautan kembali setelah pelanggan masuk ke akunnya.
- Saat keluar dari akun, data pembeli di halaman checkout ikut dihapus.
- Belum pernah dicoba di toko sungguhan: email poin ke kotak masuk asli, pergantian tahun otomatis di server, dan tampilan di iPhone asli.

## 0.2.0
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.1.
- Lacak resi: tombol Lacak ada di halaman invoice dan detail pesanan. Untuk 8 kurir (J&T, AnterAja, Pos Indonesia, TIKI, Ninja, Lion Parcel, SPX, ID Express), hasil lacak langsung terbuka. Untuk JNE, SiCepat, dan Wahana, nomor resi disalin lalu halaman kurir dibuka. Alamat lacak kurir sendiri bisa diisi di Pengaturan > Pengiriman.
- Checkout Links (menu Apps): tautan untuk iklan atau chat yang langsung membuka Checkout dengan barang dan kupon pilihan Anda.
- Peta situs dibuat otomatis, supaya mesin pencari lebih mudah menemukan halaman toko.
- Rating & Review, awalnya mati: nyalakan di Pengaturan > General, kotak Fitur. Pembeli memberi bintang dan ulasan dari halaman invoice. Staf bisa membalas atau menyembunyikan ulasan di Produk > Ulasan.
- Pelacakan iklan, awalnya mati: isi ID Meta, TikTok, atau Google Analytics di Apps > Pelacakan. Pengunjung ditanya izin dulu. Nama, email, telepon, alamat, dan nomor pesanan tidak dikirim.
- Feed produk, awalnya mati: nyalakan di Apps > Google Merchant untuk mendapat alamat katalog bagi Google, Meta, dan TikTok.
- Pelacakan iklan dan feed produk belum pernah dicoba dengan akun Google, Meta, atau TikTok sungguhan.
- Menambah staf, menjadikan seseorang staf, atau mengganti kata sandi staf sekarang meminta kata sandi Anda sendiri.
- Halaman Koneksi MCP berisi cara memasang untuk setiap aplikasi AI. Token bisa diberi nama dan masa berlaku. Tombol "Buat token" muncul setelah admin mengizinkan Coding agent di menu Integrasi & Sistem, bagian Akses MCP.
- Halaman Backup mengingatkan bahwa foto dan file tidak ikut di dalam file backup.
- Pencarian dan filter di tabel tidak lagi kacau saat mengetik cepat.

## 0.1.1
Perbaikan supaya toko baru bisa langsung menerima pesanan.

- Daftar kecamatan untuk alamat pembeli kini terisi sendiri saat Anda pertama kali membuka Home. Kalau gagal, Home menampilkan alasannya dan satu tombol untuk mencoba lagi.
- Home memberi tahu kalau belum ada kurir, dengan tombol untuk menambahkannya.
- Kalau pengiriman belum disiapkan, pembeli membaca pesan yang jelas di checkout, bukan pencarian alamat yang kosong.
- Checkout dan halaman invoice hanya menjanjikan email kalau toko Anda memang mengirimnya. Kalau tidak, pembeli diminta menyimpan alamat halaman invoice, dengan tombol untuk menyalinnya.
- Checkout menjelaskan bahwa data pembeli yang tidak jadi memesan disimpan 30 hari. Setelah itu datanya terhapus sendiri.

Yang perlu Anda lakukan: buka Home sekali. Kalau ada kotak kuning, tekan tombolnya. Toko yang sudah menerima pesanan tidak perlu mengatur apa pun.
Kalau Anda membuka pendaftaran reseller tetapi email belum aktif, periksa kalimat pembukanya di Reseller > Formulir. Kalimat lama menjanjikan kabar lewat email.

## 0.1.0
Versi pertama.

- Toko dengan halaman produk, kategori, keranjang, dan pemesanan tanpa akun.
- Produk dengan ukuran dan warna, stok, paket, dan produk digital.
- Tarif kurir per wilayah yang Anda tulis sendiri.
- Transfer bank dengan kode unik dan bukti dari pembeli, serta bayar di tempat.
- Pembayaran online lewat Duitku kalau Anda punya akunnya. Awalnya mati.
- Pengiriman dengan nomor resi, retur, dan pengembalian uang yang dicatat.
- Kupon, potongan harga, dan harga khusus reseller.
- Laporan penjualan dan stok dengan unduhan Excel.
- Hak akses untuk tiap staf.
