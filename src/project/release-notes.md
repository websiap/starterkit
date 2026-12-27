Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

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
