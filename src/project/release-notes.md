Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.1.6
Hanya kalau Anda menyalakan Akses MCP di Pengaturan:
- Di halaman Koneksi MCP, tombol "Buat token" kini ada di bagian atas halaman dan di bawah panduan untuk Claude Code, Codex, Cursor, serta Aplikasi lain.
- Tombol ini menggantikan formulir lipat sebelumnya dan membuka jendela untuk membuat token manual.
- Tombol "Buat token" muncul setelah Pemilik mengizinkan Coding agent di Pengaturan, bagian Akses MCP. Jika belum diizinkan, Pemilik melihat petunjuk tempat mengaturnya di halaman Koneksi MCP.
- Jika "Yang boleh memakai MCP" diatur ke "Semua pengguna", Tim CS juga bisa memakai tombol itu. Jika diatur ke "Hanya admin", hanya Pemilik yang bisa memakainya.
- Setelah token dibuat, jendela tetap terbuka sampai Anda menekan "Saya sudah menyalin token", agar tidak tertutup sebelum token disalin.

## 0.1.5
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.4.

WhatsApp Cloud API:
- Aplikasi kini membaca laporan dari Meta tentang pesan yang ternyata tidak sampai. Dulu pesan seperti itu tetap tertulis terkirim.
- Kotak Masuk menandainya "Gagal terkirim" dengan alasannya, misalnya nomor tidak terdaftar di WhatsApp, sudah lewat 24 jam, atau ada masalah pembayaran di Meta. Ini berlaku untuk jawaban bot, balasan otomatis, balasan tim, kampanye, dan tindak lanjut.
- Kalau jawaban panjang dikirim dalam beberapa pesan, tertulis bagian mana yang tidak sampai.
- Laporan bisa datang beberapa saat setelah pesan dikirim. Anda tidak perlu mengatur apa pun di Meta.
- Laporan hanya terbaca untuk pesan yang dikirim setelah memperbarui. Tanda "sampai" atau "dibaca" tidak ditampilkan.
- Fitur ini belum dicoba dengan akun WhatsApp sungguhan.

Kampanye dan tindak lanjut otomatis:
- Pelanggan yang pesannya dilaporkan gagal pindah ke "gagal" di Riwayat Kampanye. Kirim lagi dengan kode dan segmen yang sama untuk mencobanya lagi. Yang sudah menerima tidak dikirimi dua kali.
- Tindak lanjut yang dilaporkan gagal dicoba lagi, paling banyak tiga kali.

Semua kanal:
- Jawaban AI dan balasan tim kini menunggu paling lama 15 detik. Kalau WhatsApp atau GOWA tidak menjawab, tertulis bahwa pesan mungkin sudah sampai.

Koneksi MCP, hanya kalau Anda menyalakan Akses MCP di Pengaturan:
- Halamannya kini berisi cara memasang untuk Claude, ChatGPT, Gemini, dan aplikasi lain. Token manual bisa diberi nama dan masa berlaku.
- Halaman ini tidak ada di menu. Buka dengan menambahkan /app/mcp di belakang alamat aplikasi Anda.
- Aplikasi AI yang terhubung baru bisa membaca profil akun Anda, belum percakapan pelanggan.

## 0.1.4
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.3.

Pesan yang gagal terkirim:
- Kotak Masuk kini menjelaskan alasannya dengan bahasa biasa dan apa yang bisa dilakukan, misalnya pelanggan memblokir bot, token kedaluwarsa, atau terlalu banyak pesan. Pesan asli dari kanal tetap bisa dibuka di "Teks asli".
- "Belum pasti terkirim" berarti kanal tidak menjawab. Pesannya mungkin sudah sampai, jadi pastikan dulu ke pelanggan sebelum mengirim ulang.

Kampanye:
- Riwayat Kampanye menunjukkan berapa yang terkirim, gagal, dan belum pasti, lengkap dengan nama pelanggan dan alasannya.
- Kirim lagi dengan kode dan segmen yang sama untuk mencoba yang gagal. Yang sudah menerima, atau mungkin sudah menerima, tidak dikirimi dua kali.
- Pesan yang gagal tidak lagi mengurangi batas harian.
- Kampanye dari versi lama tidak menyimpan siapa yang gagal, jadi semuanya tetap tertulis terkirim. Untuk pelanggan itu, pakai kode baru.

Tindak lanjut otomatis:
- Yang gagal dicoba lagi, paling banyak tiga kali. Kalau tetap gagal, alasannya tampak di Kotak Masuk.

WhatsApp Cloud API:
- Memakai versi terbaru dari Meta, karena versi lama berhenti pada 21 Januari 2027. Anda tidak perlu mengubah apa pun. Setelah memperbarui, coba kirim satu pesan ke nomor sendiri.
- Sebagian kegagalan baru dilaporkan Meta beberapa saat setelah pesan dikirim. Aplikasi belum membaca laporan itu, jadi pesan bisa tertulis terkirim padahal tidak sampai.

Akun:
- Mengganti kata sandi admin, menambah admin, atau menjadikan seseorang admin di menu Pengguna kini meminta kata sandi Anda sendiri. Bisa dimatikan di Pengaturan.
- Terlalu sering salah mengisi kata sandi lama di Profil membuat Anda harus menunggu sampai 15 menit.
- Pencarian di tabel tidak lagi hilang saat Anda mengetik sambil mengubah filter.

## 0.1.3
Sebelum memperbarui, unduh backup dari menu Backup. Setelahnya tidak bisa kembali ke versi lama.

Yang perlu Anda lakukan setelah memperbarui:
- Buka Koneksi Kanal. Bot Telegram lama mendapat pengaman sendiri begitu ada pesan masuk. Kalau tidak tertulis "Terhubung", tekan "Hubungkan ulang".
- Kalau "Pendaftaran publik" pernah menyala, buka menu Pengguna dan nonaktifkan akun yang tidak Anda kenal. Hanya Pemilik yang kini menambah orang.

Penting:
- Pesan yang lebih dari 90 hari kini benar-benar dihapus, bertahap, kecuali percakapan dengan tiket terbuka.
- Bot kini diminta menolak topik di luar bisnis Anda. Topik lain bisa Anda izinkan di Instruksi tambahan. AI bisa keliru.
- Pengaturan AI pindah dari Pengaturan ke Agen Saya. Isian lama tetap ada.
- Analisis percakapan setiap malam dan Kopilot awalnya mati, karena memakai kunci AI Anda. Nyalakan di Wawasan & Perbaikan.
- Biaya analisis, saran balasan, dan uji bot kini ikut dihitung di Biaya AI dan batas bulanan.

Baru:
- Telegram: tempel token, lalu tekan "Hubungkan".
- Balasan Otomatis: jawaban tetap dan menu tanpa AI.
- Stiker, foto, video, dan dokumen tercatat di Kotak Masuk. Foto Telegram bisa dibuka.

Yang berubah:
- Mengirim kampanye, menjalankan analisis, memutuskan usulan perbaikan, dan mengatur bot kini hanya untuk Pemilik. Tim CS masih bisa menjeda bot.
- "hubungi admin", "minta CS", dan kalimat serupa kini memanggil tim Anda, kecuali Anda pernah mengubah kata-katanya.
- Pencarian Vectorize kini bernama Pencarian makna. Kalau menyala, dokumen terkirim sendiri dengan jatah Cloudflare Anda. Hanya Pemilik yang bisa mengirim ulang.
- Tanpa AI, pesan yang tidak terjawab mendapat pesan maaf dan menjadi tiket.
- WhatsApp dan GOWA belum diperiksa aplikasi. Coba kirim pesan sendiri.
- Meta bisa menagih setiap pesan kampanye WhatsApp.
- Saat batas biaya AI tercapai, analisis dan tindak lanjut otomatis berhenti. Jawaban ke pelanggan berhenti atau memakai model hemat.
- Balasan yang gagal terkirim tampak di Kotak Masuk.
