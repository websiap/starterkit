// Minimal 24x24 SVG path data and brand colors for the 9 supported social platforms.
// Drawn directly onto <canvas> via Path2D so PNG exports stay crisp at any resolution.

export const SOCIAL_PLATFORMS = [
  'instagram',
  'facebook',
  'youtube',
  'tiktok',
  'x',
  'telegram',
  'whatsapp',
  'threads',
  'website',
] as const

export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number]

export type SocialIconStyle = 'round' | 'outline' | 'brand' | 'icon'
export type SocialDisplayStyle = 'row' | 'each'

export const SOCIAL_META: Record<SocialPlatform, { label: string; brand: string; glyph: string }> = {
  instagram: {
    label: 'Instagram',
    brand: '#E4405F',
    glyph: 'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm5 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 2.2A2.8 2.8 0 1 1 9.2 12 2.8 2.8 0 0 1 12 9.2zm5.2-3.4a1.2 1.2 0 1 0 1.2 1.2 1.2 1.2 0 0 0-1.2-1.2z',
  },
  facebook: {
    label: 'Facebook',
    brand: '#1877F2',
    glyph: 'M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z',
  },
  youtube: {
    label: 'YouTube',
    brand: '#FF0000',
    glyph: 'M21.8 8.001a2.75 2.75 0 0 0-1.94-1.95C18.15 5.6 12 5.6 12 5.6s-6.15 0-7.86.45A2.75 2.75 0 0 0 2.2 8C1.75 9.72 1.75 12 1.75 12s0 2.28.45 4a2.75 2.75 0 0 0 1.94 1.95c1.71.45 7.86.45 7.86.45s6.15 0 7.86-.45a2.75 2.75 0 0 0 1.94-1.95c.45-1.72.45-4 .45-4s0-2.28-.45-3.999zM10 15.2V8.8l5.5 3.2-5.5 3.2z',
  },
  tiktok: {
    label: 'TikTok',
    brand: '#111111',
    glyph: 'M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 1 1-2.59-2.6c.27 0 .53.04.77.12V9.77a5.68 5.68 0 0 0-.77-.05A5.68 5.68 0 1 0 15.54 15.4V9.13a7.33 7.33 0 0 0 4.28 1.37V7.41a4.28 4.28 0 0 1-3.22-1.59z',
  },
  x: {
    label: 'X',
    brand: '#111111',
    glyph: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z',
  },
  telegram: {
    label: 'Telegram',
    brand: '#26A5E4',
    glyph: 'M20.665 3.717l-17.73 6.837c-1.21.486-1.203 1.161-.222 1.462l4.552 1.42 10.532-6.645c.498-.303.953-.14.579.192l-8.533 7.701-.314 4.692c.46 0 .663-.211.921-.46l2.211-2.15 4.599 3.397c.848.467 1.457.227 1.668-.785l3.019-14.228c.309-1.239-.473-1.8-1.282-1.434z',
  },
  whatsapp: {
    label: 'WhatsApp',
    brand: '#25D366',
    glyph: 'M12.04 2a9.95 9.95 0 0 0-8.6 14.95L2 22l5.2-1.36A9.96 9.96 0 1 0 12.04 2zm5.8 14.12c-.24.68-1.42 1.3-1.96 1.38-.5.08-1.14.11-1.84-.12-.42-.14-.97-.32-1.67-.62-2.94-1.27-4.86-4.24-5.01-4.44-.15-.2-1.2-1.6-1.2-3.05s.76-2.16 1.03-2.46c.27-.3.59-.37.78-.37h.57c.18 0 .43-.07.67.51.25.6.84 2.06.92 2.21.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.3.77 1.27 1.65 2.05 1.14 1.01 2.1 1.33 2.4 1.48.3.15.47.12.64-.08.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.72.81 2.02.96.3.15.49.22.56.34.07.12.07.7-.17 1.38z',
  },
  threads: {
    label: 'Threads',
    brand: '#111111',
    glyph: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm3.7 13.4c-.7 1.1-2 1.7-3.6 1.7-2.6 0-4.4-1.8-4.4-4.5s1.8-4.7 4.5-4.7c2 0 3.5 1.1 3.9 2.9h-1.8c-.3-.9-1.1-1.4-2.1-1.4-1.6 0-2.6 1.2-2.6 3.2 0 1.9 1 3 2.6 3 1.1 0 1.9-.5 2.2-1.3h-2.4v-1.4h4.3c0 1-.2 1.9-.6 2.5z',
  },
  website: {
    label: 'Website',
    brand: '#0f766e',
    glyph: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.93 9h-3.02a15.6 15.6 0 0 0-1.38-5.01A8.03 8.03 0 0 1 18.93 11zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14A8.2 8.2 0 0 1 4 12c0-.69.09-1.36.26-2h3.38a16.5 16.5 0 0 0-.14 2c0 .68.05 1.35.14 2H4.26zm.81 2h3.02a15.6 15.6 0 0 0 1.38 5.01A8.03 8.03 0 0 1 5.07 16zm3.02-8H5.07a8.03 8.03 0 0 1 4.4-5.01A15.6 15.6 0 0 0 8.09 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66a14.7 14.7 0 0 1-.16-2c0-.68.06-1.35.16-2h4.68c.1.65.16 1.32.16 2s-.06 1.35-.16 2zm.2 5.96A15.6 15.6 0 0 0 15.91 16h3.02a8.03 8.03 0 0 1-4.39 3.96zM16.36 14c.09-.65.14-1.32.14-2s-.05-1.35-.14-2h3.38c.17.64.26 1.31.26 2s-.09 1.36-.26 2h-3.38z',
  },
}

export function drawSocialIcon(
  ctx: CanvasRenderingContext2D,
  platform: SocialPlatform,
  cx: number,
  cy: number,
  size: number,
  style: SocialIconStyle,
  fgColor: string,
): void {
  const meta = SOCIAL_META[platform]
  const r = size / 2
  ctx.save()

  if (style === 'round') {
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fillStyle = fgColor
    ctx.globalAlpha = 0.16
    ctx.fill()
    ctx.globalAlpha = 1
  } else if (style === 'outline') {
    ctx.beginPath()
    ctx.arc(cx, cy, r - 1, 0, Math.PI * 2)
    ctx.strokeStyle = fgColor
    ctx.lineWidth = Math.max(1.8, size * 0.06)
    ctx.globalAlpha = 0.72
    ctx.stroke()
    ctx.globalAlpha = 1
  } else if (style === 'brand') {
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fillStyle = meta.brand
    ctx.fill()
  }

  const glyphScale = style === 'icon' ? size / 24 : (size * 0.56) / 24
  ctx.translate(cx - 12 * glyphScale, cy - 12 * glyphScale)
  ctx.scale(glyphScale, glyphScale)
  ctx.fillStyle = style === 'brand' ? '#ffffff' : fgColor
  ctx.fill(new Path2D(meta.glyph))
  ctx.restore()
}
