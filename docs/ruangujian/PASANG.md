# Panduan RuangUjian untuk admin

Panduan ini untuk orang yang memasang dan mengurus RuangUjian di sekolah, bimbel, atau lembaga lain. Tidak perlu bisa membuat program.

## 1. Yang perlu disiapkan

- **Akun Cloudflare.** Aplikasi berjalan di akunmu sendiri. Paket gratisnya cukup untuk ujian dengan 300 peserta bersamaan, sekitar 2 sampai 4 sesi penuh sehari.
- **Penyimpanan berkas Cloudflare, namanya R2.** Dipakai untuk gambar dan audio di soal. Cloudflare **meminta metode pembayaran** (kartu atau PayPal) sebelum R2 bisa diaktifkan, walaupun ada jatah gratis. Pemakaian di atas jatah gratis ditagih oleh Cloudflare.
- **Daftar peserta**: nomor (misalnya NIS), nama, dan kelas. Lebih mudah kalau sudah ada di Excel.

### Kalau tidak punya metode pembayaran

Aplikasinya sendiri tetap berjalan tanpa R2. Yang tidak bisa dipakai hanya gambar dan audio di soal; tombolnya tidak muncul, dan halamannya menjelaskan alasannya. Rumus, bacaan, dan semua tipe soal tetap bisa.

Tetapi pemasang di situs meminta R2 aktif lebih dulu. Untuk memasang tanpa R2, minta bantuan orang yang biasa memasang aplikasi: ia menghapus baris `r2_buckets` di `wrangler.jsonc`, lalu memasang dengan `bun run deploy`. R2 bisa ditambahkan belakangan tanpa kehilangan data.

## 2. Memasang

1. Di dasbor Cloudflare, buka **R2** dan aktifkan.
2. Buka situs pemasang, hubungkan akun Cloudflare, lalu pilih **RuangUjian**.
3. Isi nama aplikasi dan ikuti langkahnya sampai selesai.
4. Buka alamat aplikasi yang baru. Buat akun admin. Simpan kata sandinya di tempat aman.
5. Isi pengaturan awal: jenis lembaga, nama, kota, dan zona waktu. Jenis lembaga mengubah sebutan (Siswa atau Peserta, Kelas atau Kelompok) dan bawaan ujian baru. Semua ini bisa diganti nanti di **Pengaturan**.
6. Pilih **contoh** untuk mencoba. Isinya satu bank soal, satu ujian, dan satu sesi yang sudah dibuka. Bisa dihapus sekali tekan.

Logo dipasang di **Logo & aplikasi**. Akun guru dibuat di **Pengguna** dengan peran Pengajar. Setiap guru hanya melihat bank soal dan ujiannya sendiri, sedangkan admin melihat semuanya.

## 3. Ujian pertama, dari awal sampai nilai

1. **Peserta.** Buka **Peserta**, lalu **Impor dari Excel**. Kelas yang belum ada dibuat otomatis, dan setiap peserta mendapat PIN. Hanya admin yang bisa melihat PIN.
2. **Kartu.** Tekan **Cetak kartu**. Delapan kartu muat di satu lembar A4. Isinya nomor, PIN, dan kode QR alamat aplikasi.
3. **Soal.** Buka **Bank soal**, buat bank, lalu tulis soal satu per satu atau tekan **Impor**. Yang diimpor selalu kamu periksa dulu sebelum disimpan.
4. **Ujian.** Buka **Ujian**, buat ujian, ambil soal dari bank, lalu periksa **Pengaturan**: lama ujian, acak soal, nilai lulus, dan kapan hasil terlihat. Tekan **Terbitkan**. Setelah terbit, mengubah soal di bank tidak mengubah ujian ini.
5. **Sesi.** Di bagian **Sesi**, tentukan waktu, ruang, pengawas, dan siapa yang ikut: kelas tertentu, orang tertentu, atau siapa saja lewat tautan.
6. **Coba dulu.** Buat sesi kecil untuk diri sendiri dan kerjakan dengan HP yang akan dipakai peserta.
7. **Hasil.** Setelah selesai, buka bagian **Hasil**. Koreksi uraian, periksa **Analisis soal**, lalu tekan **Umumkan hasil** kalau hasilnya diatur untuk diumumkan sendiri. Nilai bisa diunduh sebagai Excel atau dicetak.

Kunci yang ternyata salah bisa dikoreksi walaupun ujian sudah selesai: buka soalnya di bagian **Soal**, lalu **Koreksi kunci atau poin**. Semua jawaban dinilai ulang.

## 4. Hari ujian

**Sehari sebelumnya**

- Buka sesinya. Kalau tertulis **Siap dijalankan**, tidak ada yang kurang.
- Cetak **daftar hadir** dari pilihan di kartu sesi.
- Ingatkan peserta untuk mengisi baterai dan membawa kartunya. Untuk soal audio, bawa earphone.

**Saat ujian**

- Pengawas membuka **Pengawasan** dan memilih sesinya. Kalau sesi memakai token, tuliskan di papan.
- Peserta membuka alamat aplikasi, lalu masuk dengan nomor dan PIN.
- Layar pengawasan berubah sendiri. Tidak perlu dimuat ulang.

| Kejadian | Yang dilakukan |
|---|---|
| Internet peserta terputus | Biarkan ia lanjut mengerjakan. Jawaban tersimpan di perangkatnya dan terkirim saat tersambung lagi. Jangan menutup atau menghapus data browser. |
| Peserta terkunci karena keluar dari halaman ujian | Tekan **Buka kunci** setelah memeriksa. Waktunya tetap berjalan selama terkunci; tambahkan menit kalau perlu. |
| HP rusak atau diganti | Buka nama peserta, lalu reset perangkatnya. Peserta masuk lagi di perangkat baru dan jawaban yang sudah terkirim tetap ada. |
| Listrik atau internet sekolah mati | Tekan **Jeda sesi**. Waktu semua peserta berhenti sampai dilanjutkan. |
| Lupa PIN | Admin membuka **Peserta** dan membuat PIN baru. |
| Ujian tidak muncul di halaman peserta | Di kartu sesi, pilih **Kenapa tidak muncul?** dan tulis nomornya. |
| Ada yang tidak hadir | Setelah sesi selesai, tekan **Buat susulan**. Pesertanya terisi otomatis. |

Kalau waktu habis, jawaban dikumpulkan sendiri.

## 5. Backup

Buka **Backup** dan unduh berkasnya setelah setiap ujian penting. Isinya peserta, soal, ujian, jawaban, dan nilai, jadi simpan di tempat aman.

- **Gambar dan audio tidak ikut.** Berkasnya ada di R2 dan perlu disalin terpisah.
- Berkas yang tidak dipakai lagi dihapus otomatis setiap malam. Kalau backup lama dipulihkan, gambar yang sudah terhapus tidak kembali, dan di soalnya tertulis "Gambar tidak bisa dimuat". Pasang lagi gambarnya.
- Memulihkan backup belum bisa dari halaman aplikasi. Minta bantuan orang yang memasangnya.

## 6. Bantuan AI (boleh tidak dipakai)

Di **Pengaturan**, bagian **Bantuan AI**, isi penyedia, model, dan kunci API. Setelah itu guru bisa membuat soal dari materi dan meminta saran nilai uraian. Penyedia AI menagih pemakaiannya langsung kepadamu. Pasang batas biaya di situs penyedianya.

Nama, nomor, dan kelas tidak dikirim, tetapi materi dan isi jawaban dikirim. AI bisa keliru: soal dan nilainya tetap diperiksa guru sebelum disimpan.

## 7. Yang belum ada di versi 1

- Kamera, rekaman layar, dan browser khusus yang mengunci HP. Aplikasi mencatat peserta yang keluar dari halaman, tetapi tidak bisa mencegah peserta memakai HP kedua.
- Layar penuh di iPhone, karena browsernya tidak mengizinkan.
- Soal tabel centang (matriks) dan melabeli gambar, jawaban berupa foto, dan rekaman suara peserta.
- Nilai minus, bobot per kompetensi, dan ujian yang terbagi dalam beberapa bagian.
- Rumus dari Word. Tulis ulang rumusnya di antara tanda `$`.
- Berita acara, sertifikat, dan kiriman email atau WhatsApp ke peserta.
- Beberapa lembaga dalam satu aplikasi. Pasang satu aplikasi untuk setiap lembaga.
