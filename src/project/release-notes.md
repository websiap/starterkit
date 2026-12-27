Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.1.3
Sebelum memperbarui, unduh backup dari menu Backup. Setelah itu aplikasi tidak bisa kembali ke versi lama.

Yang perlu Anda lakukan setelah memperbarui:
- Buka Koneksi Kanal. Bot Telegram lama mendapat pengaman sendiri begitu ada pesan masuk. Kalau tidak tertulis "Terhubung", tekan "Hubungkan ulang".
- Kalau "Pendaftaran publik" pernah menyala, buka menu Pengguna dan nonaktifkan akun yang tidak Anda kenal. Kini hanya Pemilik yang bisa menambah orang.

Penting:
- Pesan yang lebih dari 90 hari kini benar-benar dihapus, bertahap setiap malam. Percakapan dengan tiket terbuka tidak dihapus.
- Bot kini diminta melayani urusan bisnis Anda saja dan menolak topik lain dengan sopan. Topik lain bisa Anda izinkan di Instruksi tambahan. AI tetap bisa keliru.
- Pengaturan AI pindah dari Pengaturan ke Agen Saya: identitas, instruksi, kunci, cadangan, dan batas biaya. Isian lama tetap ada.
- Analisis percakapan setiap malam awalnya mati, karena memakai kunci AI Anda dan biasanya berbayar. Pemilik bisa menyalakannya di Wawasan & Perbaikan. Kopilot ikut mati.
- Biaya analisis, saran balasan, dan uji bot kini ikut dihitung di Biaya AI dan batas bulanan. Angkanya bisa naik.

Baru:
- Telegram cukup dengan token: tempel, lalu tekan "Hubungkan".
- Balasan Otomatis: jawaban tetap dan menu pilihan tanpa AI.
- Stiker, foto, video, dan dokumen kini tercatat di Kotak Masuk. Foto dari Telegram bisa dibuka.

Yang berubah:
- "hubungi admin", "minta CS", dan kalimat serupa kini memanggil tim Anda, kecuali daftar katanya pernah Anda ubah.
- Tanpa AI, pesan yang tidak terjawab mendapat pesan maaf dan tim Anda mendapat tiket.
- WhatsApp dan GOWA belum diperiksa aplikasi. Coba kirim pesan sendiri.
- Meta bisa menagih setiap pesan kampanye WhatsApp.
- Saat batas biaya AI tercapai, analisis dan tindak lanjut otomatis berhenti. Untuk jawaban ke pelanggan, Anda memilih model hemat atau menghentikan AI.
- Kotak Masuk menunjukkan balasan yang gagal terkirim.
