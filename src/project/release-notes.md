Release notes for shop owners, newest first (rules: `scripts/lib/release-notes.ts`).

## 0.2.0
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.1.

- Tautan lacak resi: tombol Lacak muncul di halaman invoice dan detail pesanan. Untuk 8 kurir (J&T, AnterAja, Pos Indonesia, TIKI, Ninja, Lion Parcel, SPX, ID Express), resi langsung terbuka. Untuk JNE, SiCepat, dan Wahana, resi disalin dan halaman kurir dibuka. Kurir sendiri bisa diisi alamat lacaknya di Pengaturan > Pengiriman.
- Checkout Links: menu baru Apps > Checkout Links untuk membuat tautan iklan atau chat yang langsung membuka Checkout dengan barang dan kupon pilihan.
- Peta situs otomatis aktif agar halaman toko mudah ditemukan mesin pencari.
- Rating & Review (awalnya mati): nyalakan di Pengaturan > General, kotak Fitur. Pembeli bisa memberi bintang dan ulasan di invoice setelah barang sampai. Staf bisa membalas atau menyembunyikan ulasan dengan alasan di Produk > Ulasan. Pesan WhatsApp Minta Ulasan ikut tersedia.
- Pelacakan iklan (awalnya mati): isi ID Meta, TikTok, atau Google Analytics di Apps > Pelacakan. Bawaannya pengunjung ditanya izin dulu, tanpa mengirim nama, email, telepon, alamat, atau nomor pesanan. Pembelian dihitung sekali per pesanan.
- Feed produk (awalnya mati): nyalakan di Apps > Google Merchant untuk mendapat alamat katalog Google, Meta, dan TikTok beserta kode verifikasi toko. Alamat feed bersifat rahasia dan bisa diganti kapan saja.
- Pelacakan iklan dan feed produk belum pernah dicoba dengan akun Google, Meta, atau TikTok sungguhan.
- Keamanan akun staf: mengubah sandi staf, menambah staf, menaikkan peran ke staf, atau mematikan aturan ini kini meminta sandi Anda sendiri. Salah sandi saat mengganti sandi juga dibatasi.
- Halaman Backup kini mengingatkan bahwa foto dan file tidak ikut di dalam file backup.
- Koneksi MCP menampilkan panduan tiap aplikasi AI; token manual bisa diberi nama dan masa berlaku.
- Filter dan pencarian pada tabel tidak lagi saling menimpa saat diubah cepat.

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
