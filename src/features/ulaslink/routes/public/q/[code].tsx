import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { httpUrl } from '@/features/ulaslink/contract'
import { escapeHtml, scriptJson } from '@/features/ulaslink/html'
import { mapsApiKey } from '@/features/ulaslink/maps'
import { verifyQrCode } from '@/features/ulaslink/qr'
import { sessionToken } from '@/features/auth/http'

export const GET: Handler<Env> = async c => {
  if (!c.env.QR_SECRET || c.env.QR_SECRET.length < 32) {
    return c.text('Konfigurasi QR_SECRET tidak valid.', 503)
  }
  const code = c.req.param('code') ?? ''
  const validId = await verifyQrCode(code, c.env.QR_SECRET)
  if (!validId) {
    return c.text('QR Code tidak valid atau tanda tangan rusak.', 403)
  }

  const db = database(c.env)
  const business = await db.ulaslinkGetBusinessByQrCode(code)
  if (business) {
    try {
      c.executionCtx.waitUntil(db.ulaslinkRecordScan(business.id).catch((err: unknown) => console.error(err)))
    } catch {
      // executionCtx unavailable
    }
    if (!business.gating_enabled && httpUrl(business.google_review_url)) {
      return c.redirect(business.google_review_url, 302)
    }
    return c.redirect(`/r/${business.slug}`, 302)
  }

  // Blank QR code
  const { user } = await db.authStatus(sessionToken(c))
  if (!user) {
    return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`, 302)
  }

  const apiKey = mapsApiKey(c.get('publicSettings'), c.env)
  const mapsScript = apiKey && `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places`
  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Aktifkan QR Code — UlasLink</title>
  <style>
    body { margin: 0; min-height: 100dvh; display: grid; place-items: center; background: #0f172a; color: #f8fafc; font-family: system-ui, sans-serif; padding: 1.5rem; }
    .card { width: 100%; max-width: 440px; background: #1e293b; border: 1px solid #334155; border-radius: 1rem; padding: 2rem; box-sizing: border-box; }
    h1 { margin: 0 0 0.5rem; font-size: 1.5rem; }
    p { margin: 0 0 1.5rem; color: #94a3b8; font-size: 0.875rem; }
    .form-group { display: flex; flex-direction: column; gap: 0.5rem; margin-bottom: 1.25rem; }
    label { font-size: 0.875rem; font-weight: 600; color: #cbd5e1; }
    input { width: 100%; box-sizing: border-box; background: #0f172a; border: 1px solid #334155; border-radius: 0.5rem; padding: 0.75rem; color: #fff; font-size: 1rem; outline: none; }
    input:focus { border-color: #0d9488; }
    button { width: 100%; background: #0d9488; color: #fff; border: none; border-radius: 0.5rem; padding: 0.875rem; font-size: 1rem; font-weight: 600; cursor: pointer; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .error { background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.3); color: #fca5a5; padding: 0.75rem; border-radius: 0.5rem; font-size: 0.875rem; margin-bottom: 1rem; display: none; }
    .helper { font-size: 0.75rem; color: #64748b; margin-top: 0.25rem; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Aktifkan QR Code</h1>
    <p>Hubungkan stiker QR code ini dengan profil Google Bisnis Anda.</p>
    <div id="err" class="error"></div>
    <form id="activate-form">
      <div class="form-group">
        <label for="name">Nama Bisnis</label>
        <input id="name" name="name" required placeholder="Contoh: Kopi Sore" />
      </div>
      <div class="form-group">
        <label for="review-url">Link Google Review</label>
        <input id="review-url" name="googleReviewUrl" type="url" required placeholder="https://g.page/r/.../review" />
        <span class="helper">Link ajakan ulasan dari Google Maps profil bisnis Anda.</span>
      </div>
      <div class="form-group">
        <label for="wa">Nomor WhatsApp</label>
        <input id="wa" name="whatsappContact" required placeholder="081234567890" />
        <span class="helper">Untuk menerima kritik & saran pelanggan bila rating rendah.</span>
      </div>
      <button id="submit-btn" type="submit">Aktifkan Sekarang</button>
    </form>
  </div>
  ${mapsScript ? `<script src="${escapeHtml(mapsScript)}"></script>` : ''}
  <script>
    const form = document.getElementById('activate-form');
    const errBox = document.getElementById('err');
    const btn = document.getElementById('submit-btn');
    const nameInput = document.getElementById('name');
    const urlInput = document.getElementById('review-url');

    if (window.google && google.maps && google.maps.places) {
      try {
        const autocomplete = new google.maps.places.Autocomplete(nameInput, { types: ['establishment'] });
        autocomplete.addListener('place_changed', () => {
          const place = autocomplete.getPlace();
          if (place.name) nameInput.value = place.name;
          if (place.place_id) urlInput.value = 'https://search.google.com/local/writereview?placeid=' + place.place_id;
        });
      } catch (e) {
        console.warn('Google Places init failed:', e);
      }
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      btn.textContent = 'Mengaktifkan…';
      errBox.style.display = 'none';

      const payload = {
        code: ${scriptJson(code)},
        name: nameInput.value.trim(),
        googleReviewUrl: urlInput.value.trim(),
        whatsappContact: document.getElementById('wa').value.trim()
      };

      try {
        const res = await fetch('/api/qr-activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gagal mengaktifkan QR');
        window.location.href = data.redirectUrl || '/app';
      } catch (err) {
        errBox.textContent = err.message || 'Terjadi kesalahan.';
        errBox.style.display = 'block';
        btn.disabled = false;
        btn.textContent = 'Aktifkan Sekarang';
      }
    });
  </script>
</body>
</html>`
  return c.html(html)
}
