import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { httpUrl } from '@/features/ulaslink/contract'
import { escapeHtml, scriptJson } from '@/features/ulaslink/html'
import { countScan } from '@/features/ulaslink/scan'
import { normalizeWhatsapp } from '@/features/ulaslink/server'

export const GET: Handler<Env> = async c => {
  const slug = c.req.param('slug')
  if (!slug) return c.text('Halaman tidak ditemukan', 404)

  const business = await database(c.env).ulaslinkGetBusinessBySlug(slug)
  // Saving refuses other addresses; checked again because a restored backup can hold anything.
  if (!business || !httpUrl(business.google_review_url)) return c.text('Halaman tidak ditemukan', 404)
  // Also counts who comes from a /q code with Review Gating on: /q leaves that visit to this page.
  countScan(c, business.id)

  if (!business.gating_enabled || !business.whatsapp_contact) {
    return c.redirect(business.google_review_url, 302)
  }

  const waNumber = normalizeWhatsapp(business.whatsapp_contact) ?? ''
  const safeName = escapeHtml(business.name)
  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex" />
  <title>${safeName} — Beri Ulasan</title>
  <style>
    :root { --paper: #f1ecdf; --ink: #1e293b; --muted: #64748b; --primary: #0d9488; --star: #f59e0b; --star-off: #cbd5e1; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100dvh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--paper);
      color: var(--ink);
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #ffffff;
      border-radius: 1.5rem;
      padding: 2.5rem 2rem;
      box-shadow: 0 20px 40px -15px rgba(15, 23, 42, 0.12);
      text-align: center;
    }
    .biz-name { font-size: 0.875rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--primary); margin: 0 0 0.75rem; }
    .prompt { font-size: 1.375rem; font-weight: 700; line-height: 1.3; margin: 0 0 1.75rem; color: var(--ink); }
    .stars { display: flex; justify-content: center; gap: 0.5rem; margin-bottom: 1rem; }
    .star {
      background: none;
      border: none;
      padding: 0.25rem;
      cursor: pointer;
      color: var(--star-off);
      transition: transform 0.15s ease, color 0.15s ease;
      -webkit-tap-highlight-color: transparent;
    }
    .star:hover { transform: scale(1.12); }
    .star.filled { color: var(--star); }
    .star svg { width: 44px; height: 44px; fill: currentColor; display: block; }
    .hint { font-size: 0.875rem; color: var(--muted); margin: 0; }
    textarea {
      width: 100%;
      min-height: 110px;
      padding: 0.875rem;
      border: 1.5px solid #e2e8f0;
      border-radius: 0.75rem;
      font-family: inherit;
      font-size: 1rem;
      resize: vertical;
      margin-bottom: 1rem;
      outline: none;
    }
    textarea:focus { border-color: var(--primary); }
    .btn {
      width: 100%;
      background: var(--primary);
      color: #ffffff;
      border: none;
      border-radius: 0.75rem;
      padding: 0.875rem 1.25rem;
      font-size: 1rem;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      display: inline-block;
    }
    .btn:hover { opacity: 0.92; }
  </style>
</head>
<body>
  <div class="card">
    <div id="stage-rate" class="stage">
      <p class="biz-name">${safeName}</p>
      <h1 class="prompt">Bagaimana pengalaman Anda bersama kami?</h1>
      <div class="stars" role="group" aria-label="Pilih rating bintang">
        ${[1, 2, 3, 4, 5].map(n => `
          <button type="button" class="star" data-value="${n}" aria-label="Bintang ${n}" aria-pressed="false">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
          </button>
        `).join('')}
      </div>
      <p class="hint">Ketuk bintang untuk menilai</p>
    </div>

    <div id="stage-redirecting" class="stage" style="display: none;">
      <p class="biz-name">${safeName}</p>
      <p class="prompt">Terima kasih! Mengarahkan Anda ke Google Review…</p>
    </div>

    <div id="stage-feedback" class="stage" style="display: none;">
      <p class="biz-name">${safeName}</p>
      <h2 class="prompt">Apa yang bisa kami tingkatkan?</h2>
      <form id="feedback-form">
        <textarea id="feedback-text" required placeholder="Ceritakan pengalaman Anda agar kami bisa segera berbenah…"></textarea>
        <button id="feedback-submit-btn" type="submit" class="btn">Kirim Masukan ke WhatsApp</button>
      </form>
    </div>

    <div id="stage-whatsapp" class="stage" style="display: none;">
      <p class="biz-name">${safeName}</p>
      <h2 class="prompt">Terima kasih atas masukan Anda!</h2>
      <p class="hint" style="margin-bottom: 1.25rem;">Jika WhatsApp tidak terbuka otomatis, silakan ketuk tombol di bawah.</p>
      <a id="wa-link" href="#" class="btn">Buka WhatsApp</a>
    </div>
  </div>

  <script>
    const businessName = ${scriptJson(business.name)};
    const googleReviewUrl = ${scriptJson(business.google_review_url)};
    const threshold = ${scriptJson(business.rating_threshold)};
    const whatsappNumber = ${scriptJson(waNumber)};

    let selectedRating = 0;
    const stageRate = document.getElementById('stage-rate');
    const stageRedirecting = document.getElementById('stage-redirecting');
    const stageFeedback = document.getElementById('stage-feedback');
    const stageWhatsapp = document.getElementById('stage-whatsapp');
    const starButtons = document.querySelectorAll('.star');
    const feedbackForm = document.getElementById('feedback-form');
    const feedbackText = document.getElementById('feedback-text');
    const waLink = document.getElementById('wa-link');

    function updateStars(hoverVal) {
      const active = hoverVal || selectedRating;
      starButtons.forEach((btn) => {
        const val = Number(btn.getAttribute('data-value') || 0);
        const isSelected = val <= active;
        btn.classList.toggle('filled', isSelected);
        btn.setAttribute('aria-pressed', String(isSelected));
      });
    }

    starButtons.forEach((btn) => {
      const val = Number(btn.getAttribute('data-value') || 0);
      btn.addEventListener('mouseenter', () => updateStars(val));
      btn.addEventListener('mouseleave', () => updateStars(0));
      btn.addEventListener('click', () => {
        selectedRating = val;
        updateStars(0);
        if (val >= threshold) {
          stageRate.style.display = 'none';
          stageRedirecting.style.display = 'block';
          window.location.href = googleReviewUrl;
        } else {
          stageRate.style.display = 'none';
          stageFeedback.style.display = 'block';
        }
      });
    });

    feedbackForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const feedback = feedbackText.value.trim();
      const message = 'Halo ' + businessName + ', saya memberikan rating ' + selectedRating + ' bintang.' + (feedback ? '\\n\\n' + feedback : '');
      const waUrl = 'https://wa.me/' + whatsappNumber + '?text=' + encodeURIComponent(message);
      stageFeedback.style.display = 'none';
      stageWhatsapp.style.display = 'block';
      waLink.setAttribute('href', waUrl);
      window.location.href = waUrl;
    });
  </script>
</body>
</html>`
  return c.html(html)
}
