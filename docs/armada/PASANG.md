# Memasang dan memakai Armada

Panduan singkat untuk admin kantor. Armada mencatat siapa memakai mobil kantor, kapan, dan untuk apa. Pegawai memesan, admin menyetujui, dan semua orang melihat kalendernya.

## 1. Pasang

Armada berjalan di akun Cloudflare milik kantor Anda sendiri. Paket gratisnya cukup, dan tidak perlu kartu kredit.

1. Buat akun di cloudflare.com kalau belum punya.
2. Buka websiap.my.id, masuk, lalu pilih **Armada** di daftar aplikasi. (Armada baru muncul di sana setelah versi pertamanya dirilis.)
3. Ikuti langkahnya sampai selesai, lalu tekan **Buka aplikasi dan buat admin**. Tombol itu membuka aplikasi Anda. Simpan alamat webnya.

Kalau kantor Anda punya tenaga IT yang memasang dari kode program, caranya ada di `README.md`, bagian "Deploy".

## 2. Buat admin pertama

Sebelum ada akun, aplikasi langsung menampilkan halaman pembuatan admin. Kalau halaman itu meminta kode setup, bukalah lewat tombol **Buka aplikasi dan buat admin** di websiap.my.id, karena tombol itu mengisikan kodenya.

- Isi nomor telepon Anda. Nomor ini dipakai untuk masuk.
- Buat kata sandi, paling sedikit 8 karakter, lalu simpan di tempat aman.
- Setelah masuk, buka profil Anda dan isi nama. Tanpa nama, pegawai melihat Anda sebagai "Tanpa nama".

Sebaiknya buat satu admin lagi, supaya ada yang bisa menyetujui saat Anda tidak ada dan bisa membantu kalau Anda lupa kata sandi.

## 3. Atur zona waktu dulu

Buka **Pengaturan**, bagian **Pemesanan**, lalu pilih WIB, WITA, atau WIT. Lakukan ini **sebelum pesanan pertama**. Kalau diganti belakangan, jam pada pesanan yang sudah ada ikut bergeser.

Semua jam di aplikasi memakai zona ini, walaupun ponsel pegawai disetel ke zona lain.

## 4. Masukkan mobil

Buka **Mobil**, lalu **Tambah mobil**. Isi nama, nomor polisi, dan jumlah kursi. Bahan bakar, fitur, dan catatan boleh kosong. Catatan tampil saat pegawai memilih mobil, misalnya "Kunci di resepsionis".

Mobil yang masuk bengkel jangan dihapus. Buka mobilnya dan matikan **Tersedia**. Pesanan yang sudah ada tidak ikut batal; aplikasi menampilkan daftarnya supaya Anda bisa membatalkan atau memindahkannya satu per satu.

## 5. Buat akun pegawai

Buka **Pengguna**, lalu **Tambah pengguna**. Isi nomor telepon, nama, dan kata sandi sementara. Pilih peran **Pegawai** untuk pegawai atau **Admin** untuk pengelola. Isi selalu namanya, karena nama itu yang tampil di kalender.

Kirim alamat aplikasi, nomor telepon, dan kata sandi sementara itu ke pegawai. Saat pertama masuk, ia diminta membuat kata sandi sendiri.

- **Lupa kata sandi**: buka menu di baris pegawai itu, pilih **Reset kata sandi**, lalu beri kata sandi sementara yang baru.
- **Pegawai keluar**: nonaktifkan akunnya. Pesanannya yang belum dimulai otomatis batal dan mobilnya bisa dipesan orang lain. Akun yang pernah memesan tidak bisa dihapus, supaya riwayatnya tetap ada.
- **Ganti nomor telepon**: belum bisa. Pegawai tetap masuk dengan nomor lama, atau Anda buatkan akun baru.

Supaya Armada bisa dipasang di layar utama ponsel, unggah ikon di **Logo & aplikasi**. Setelah itu pegawai menemukan **Pasang aplikasi** di menu akunnya.

## 6. Pemakaian sehari-hari

**Pegawai**

1. Tekan **Pesan Mobil**, pilih waktu, pilih mobil yang kosong, lalu isi keperluan dan tujuan.
2. Tunggu persetujuan. Jawabannya muncul di lonceng, di kanan atas aplikasi.
3. Kalau mobil kembali lebih cepat, buka pesanannya dan tekan **Selesaikan**. Sisa waktunya langsung bisa dipesan orang lain.
4. Kalau batal pergi, buka pesanannya dan tekan **Batalkan**.

**Admin**

- Buka **Semua Pesanan**. Pesanan yang paling dekat waktunya ada di atas. Tekan **Setujui** atau **Tolak**. Menolak harus dengan alasan, dan pegawai melihat alasan itu.
- Pesanan yang masih menunggu sudah memegang mobilnya, jadi jawab secepatnya. Yang tidak dijawab sampai waktunya habis menjadi "Kedaluwarsa".
- Butuh mobil yang sudah dipesan untuk keperluan pribadi? Batalkan pesanan itu dengan alasan.
- Pegawai butuh waktu lebih lama? Buka pesanannya, tekan **Ubah**, lalu mundurkan waktu selesainya sebelum waktu itu lewat.
- **Laporan** menampilkan jam pemakaian tiap mobil per bulan. Rinciannya bisa diunduh sebagai file CSV untuk Excel atau Google Sheets.
- Unduh **Backup** secara berkala, misalnya sebulan sekali. File itu berisi data sensitif, jadi simpan di tempat aman.

**Yang dilihat semua pegawai di kalender**: mobil, waktu, nama pemesan, Dinas atau Pribadi, dan statusnya. Tujuan dan catatan hanya dilihat pemesan dan admin.

## 7. Yang belum ada di versi ini

- Pesan lewat email atau WhatsApp. Kabar hanya muncul di dalam aplikasi, jadi admin perlu membukanya secara rutin.
- Pengingat sebelum waktu mulai atau selesai.
- Pencatatan mobil yang terlambat kembali. Pesanan selesai pada waktu yang direncanakan, dan mobilnya dianggap kosong sejak saat itu.
- Foto mobil, sopir, kilometer yang sebenarnya, biaya bensin, dan jadwal servis.
- Pesanan berulang, misalnya setiap Senin.
- Beberapa kantor dalam satu aplikasi. Tiap kantor memasang aplikasinya sendiri.
