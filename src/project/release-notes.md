Catatan rilis untuk katalog installer. Satu bagian per versi, terbaru di atas, teks biasa tanpa HTML atau format Markdown.

## 0.1.4
Perbaikan untuk langkah AI yang memakai layanan dengan awalan nama model.
- Nama model berawalan dari OpenRouter, LiteLLM, atau server AI sendiri (seperti openai/gpt-6-luna atau cx/gpt-6.2-sol) kini dikenali dengan benar dan tetap dikirim persis seperti yang Anda tulis.
- Untuk model GPT-6 selain luna dan sol, batas Max Tokens otomatis dinaikkan minimal ke 1024 agar jawaban tidak kosong karena dipakai berpikir.
- Keterangan di bawah kolom Model kini menjelaskan agar nama model ditulis persis seperti di layanan yang Anda pakai.
- Halaman dengan isi lebar kini tidak lagi membuat seluruh layar ikut bergeser ke samping.
- Di menu Pengaturan, bagian Akses MCP, penjelasan izin tulis kini tidak lagi menyebut catatan karena fitur itu tidak dipakai di Flowkit.

## 0.1.3
OpenAI menghentikan model gpt-4o, gpt-4o-mini, gpt-4.1, dan gpt-4.1-mini pada 14 Januari 2027. Perbarui aplikasi sebelum tanggal itu supaya langkah AI Anda tetap jalan.
- Jika di langkah AI Anda mengisi sendiri nama model tersebut dengan koneksi resmi OpenAI, buka menu Alur lalu kosongkan kolom Model atau ganti dengan model aktif lainnya.
- Langkah AI yang mengosongkan kolom Model kini memakai gpt-6-luna untuk OpenAI dan openai/gpt-6-luna untuk OpenRouter. Model bawaan Claude tidak berubah.
- Jawaban dan biaya AI bisa berbeda setelah diperbarui. Coba tekan tombol Uji langkah satu kali di langkah AI pada setiap alur yang memakainya.
- Pengaturan Temperature tidak lagi dikirim untuk gpt-6-luna dan model Claude terbaru (Claude 4.7 ke atas) karena tidak diterima atau diabaikan penyedia.
- Jika model di sebuah alur sudah tidak tersedia atau dihentikan, pesan gagal kini menjelaskan langkah perbaikannya dalam bahasa Indonesia.
- Jika batas Max Tokens habis sebelum ada jawaban, pesan gagal kini meminta Anda menaikkan nilai Max Tokens.
- Model yang sudah Anda isi sendiri tidak diubah otomatis. Untuk nama lama OpenAI, peringatan kini tampil di bawah kolom Model di editor alur.

## 0.1.2
Jadwal harian dan mingguan sekarang bisa diatur sesuai zona waktu setempat.
- Saat membuat jadwal Setiap Hari atau Setiap Minggu, Anda bisa memilih WIB (UTC+7), WITA (UTC+8), WIT (UTC+9), atau UTC. Jadwal baru langsung memakai WIB pukul 07.00.
- Untuk jadwal mingguan, hari juga mengikuti zona waktu yang dipilih.
- Jadwal yang sudah dibuat sebelumnya tetap berjalan di waktu yang sama seperti dulu dan ditampilkan sebagai UTC sampai Anda mengubahnya.
- Tombol kirim di formulir publik sekarang tampil lebih rapi.

## 0.1.1
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.0.
- Pengiriman WhatsApp lewat Meta sekarang memakai versi terbaru, karena versi lama berhenti pada 21 Januari 2027. Setelah memperbarui, coba kirim satu pesan ke nomor sendiri.
- Menambah admin, menjadikan seseorang admin, atau mengganti kata sandi admin lain sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin.
- Salah memasukkan kata sandi lama saat menggantinya sekarang dibatasi.
- Admin bisa mengubah nama tampilan akun di halaman Pengguna.
- Jika member hanya boleh masuk lewat Google, admin tetap bisa menambah member baru dengan alamat email Google mereka.
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan. Token untuk aplikasi AI bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca. Tombol "Buat token" muncul setelah admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Pencarian dan filter di tabel Pengguna tidak lagi kacau saat diubah dengan cepat.
- Di ponsel, menu langsung tertutup setelah dipilih.
- Huruf di aplikasi tidak lagi diambil dari Google, jadi alamat internet pengunjung tidak ikut terkirim ke sana.
- Pembuatan backup lebih ringan untuk data yang besar.
