Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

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
