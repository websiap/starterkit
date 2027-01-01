import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { httpUrl } from '@/features/ulaslink/contract'
import { escapeHtml, scriptJson } from '@/features/ulaslink/html'
import { mapsApiKey } from '@/features/ulaslink/maps'
import { verifyQrCode } from '@/features/ulaslink/qr'
import { countScan } from '@/features/ulaslink/scan'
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
    // /r counts its own visits, so a scan that goes on to it is not counted here.
    if (business.gating_enabled || !httpUrl(business.google_review_url)) return c.redirect(`/r/${business.slug}`, 302)
    countScan(c, business.id)
    return c.redirect(business.google_review_url, 302)
  }

  // Blank QR code
  const { user } = await db.authStatus(sessionToken(c))
  if (!user) {
    return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`, 302)
  }

  const apiKey = mapsApiKey(c.get('publicSettings'), c.env)
  const mapsScript = apiKey && `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&loading=async&v=weekly&callback=__gmapsReady`
  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Aktifkan QR Code — UlasLink</title>
  <style>
    body { margin: 0; min-height: 100dvh; box-sizing: border-box; display: grid; place-items: center; background: #0f172a; color: #f8fafc; font-family: system-ui, sans-serif; padding: 1.5rem; }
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
    .places-box { background: rgba(13, 148, 136, 0.08); border: 1px solid rgba(13, 148, 136, 0.35); border-radius: 0.75rem; padding: 0.875rem; margin-bottom: 1.25rem; box-sizing: border-box; }
    .places-label { font-size: 0.875rem; font-weight: 600; color: #5eead4; margin-bottom: 0.5rem; }
    .places-slot { min-height: 44px; max-width: 100%; }
    .places-slot gmp-place-autocomplete { display: block; width: 100%; max-width: 100%; box-sizing: border-box; color-scheme: dark; background: #0f172a; border: 1px solid #334155; border-radius: 0.5rem; }
    .places-hint { font-size: 0.75rem; color: #94a3b8; margin: 0.5rem 0 0; }
    .places-slot[hidden] { display: none; }
    .places-slot[hidden] + .places-hint { margin-top: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Aktifkan QR Code</h1>
    <p>Hubungkan stiker QR code ini dengan profil Google Bisnis Anda.</p>
    <div id="err" class="error"></div>
    ${mapsScript ? `<div id="places-box" class="places-box">
      <div class="places-label">Cari Lokasi Bisnis di Google Maps</div>
      <div id="places-slot" class="places-slot"></div>
      <p id="places-hint" class="places-hint">Memuat Maps…</p>
    </div>` : ''}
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
  <script>
    const form = document.getElementById('activate-form');
    const errBox = document.getElementById('err');
    const btn = document.getElementById('submit-btn');
    const nameInput = document.getElementById('name');
    const urlInput = document.getElementById('review-url');
    ${mapsScript ? `
    const MANUAL = 'Isi nama dan link ulasan sendiri di bawah.';
    const placesSlot = document.getElementById('places-slot');
    const placesHint = document.getElementById('places-hint');
    let placesFailed = false;

    function failPlaces(message) {
      placesFailed = true;
      if (placesSlot) {
        placesSlot.innerHTML = '';
        placesSlot.hidden = true;
      }
      if (placesHint) placesHint.textContent = message + ' ' + MANUAL;
    }

    window.gm_authFailure = () => failPlaces('Google menolak kunci Google Maps situs ini.');
    window.__gmapsError = () => failPlaces('Google Maps tidak bisa dibuka.');
    window.__gmapsReady = async () => {
      if (placesFailed || !placesSlot || !window.google || !google.maps || !google.maps.importLibrary) return;
      try {
        const { PlaceAutocompleteElement } = await google.maps.importLibrary('places');
        if (placesFailed) return;
        if (!PlaceAutocompleteElement) {
          failPlaces('Pencarian Google Maps tidak bisa ditampilkan.');
          return;
        }
        const autocomplete = new PlaceAutocompleteElement({ includedRegionCodes: ['id'] });
        placesSlot.innerHTML = '';
        placesSlot.appendChild(autocomplete);
        if (placesHint) placesHint.textContent = 'Pilih dari saran Google Maps agar nama dan link ulasan otomatis terisi.';

        autocomplete.addEventListener('gmp-select', async (event) => {
          try {
            const prediction = event && event.placePrediction;
            if (!prediction || typeof prediction.toPlace !== 'function') return;
            const place = prediction.toPlace();
            await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'id'] });
            const name = place.displayName || '';
            const address = place.formattedAddress || '';
            if (name) nameInput.value = name;
            if (place.id) urlInput.value = 'https://search.google.com/local/writereview?placeid=' + encodeURIComponent(place.id);
            if (placesHint) placesHint.textContent = '✓ Terhubung ke ' + name + (address ? ' (' + address + ')' : '');
          } catch (e) {
            console.warn('Fetch place fields failed:', e);
            if (placesHint) placesHint.textContent = 'Data usaha itu tidak bisa diambil dari Google Maps. ' + MANUAL;
          }
        });

        autocomplete.addEventListener('gmp-error', () => {
          if (placesHint) placesHint.textContent = 'Pencarian Google Maps gagal. ' + MANUAL;
        });
      } catch (e) {
        console.warn('Init PlaceAutocompleteElement failed:', e);
        failPlaces('Pencarian Google Maps tidak bisa ditampilkan.');
      }
    };` : ''}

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
  ${mapsScript ? `<script async src="${escapeHtml(mapsScript)}" onerror="window.__gmapsError &amp;&amp; window.__gmapsError()"></script>` : ''}
</body>
</html>`
  return c.html(html)
}
