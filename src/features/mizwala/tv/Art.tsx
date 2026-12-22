/** @jsxImportSource react */
// The drawing shown when a mosque has no slides: a mosque at dusk, in the colours of the palette. Own work.
const ARCHES = Array.from({ length: 9 }, (_, i) => `M${318 + i * 74} 560v-62q0-34 25-52q25 18 25 52v62z`).join('')
const minaret = (x: number) => `M${x} 560V250h34v310zM${x - 7} 330h48v12h-48zM${x} 250l17-58 17 58z`

export const Art = () => <div className="slide"><svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs><linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--sky1)" /><stop offset="1" stopColor="var(--sky2)" /></linearGradient></defs>
  <rect width="1280" height="720" fill="url(#dusk)" /><circle cx="905" cy="330" r="92" fill="var(--accent)" opacity=".55" />
  <path d="M0 560q320-70 640-20t640-10v190H0z" fill="var(--hill)" opacity=".5" />
  <path d={`M300 440h680v130H300zM520 440q-26-120 120-190q146 70 120 190zM634 250v-44h12v44zM372 440q-12-62 58-96q70 34 58 96zM792 440q-12-62 58-96q70 34 58 96z${minaret(250)}${minaret(996)}`} fill="var(--hill)" />
  <path d={ARCHES} fill="var(--sky2)" opacity=".55" /><path d="M0 556h1280v164H0z" fill="var(--hill)" />
</svg></div>
