Release notes for shop owners, newest first (rules: `scripts/lib/release-notes.ts`).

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
