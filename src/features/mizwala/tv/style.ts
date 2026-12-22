// The TV's own look (the starter's stylesheet is left out on /tv). One unit `--u` is 1% of the screen's longer side
// times the text scale, so landscape and portrait TVs of any resolution get the same proportions. Colours come from
// the palette class on `.tv`. System fonts only: nothing to download, so nothing to miss offline. No color-mix() or
// other recent CSS: kiosk browsers on TV boxes can be years old.
import type { Palette } from '../lib/config'

const u = (n: number) => `calc(var(--u)*${n})`

const PALETTES: Record<Palette, Record<string, string>> = {
  zaitun: { bg: '#14201C', panel: '#0F1A17', fg: '#F3EDE0', soft: '#D9D2C1', muted: '#A9A291', accent: '#D4A64A', 'accent-fg': '#14201C', line: '#5B6B65', glass: 'rgba(15,26,23,.82)' },
  malam: { bg: '#0E1626', panel: '#0A101C', fg: '#EEF2F8', soft: '#C9D3E3', muted: '#8D9AB0', accent: '#6FB7FF', 'accent-fg': '#0A101C', line: '#3A4A63', glass: 'rgba(10,16,28,.84)' },
  pasir: { bg: '#F4EEE2', panel: '#FFFDF8', fg: '#1F2A24', soft: '#3C4640', muted: '#6E6A5E', accent: '#1F6B4E', 'accent-fg': '#FFFFFF', line: '#CFC6B4', glass: 'rgba(255,253,248,.9)' },
}
const palettes = Object.entries(PALETTES).map(([name, colours]) => `.tv-root.p-${name}{${Object.entries(colours).map(([key, value]) => `--${key}:${value}`).join(';')}}`).join('\n')

export const TV_CSS = `
html,body{margin:0;height:100%;background:#000;overflow:hidden;cursor:none}
${palettes}
.tv-root{--u:1vmax;position:fixed;inset:0;background:var(--bg);color:var(--fg);font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
.tv{display:grid;width:100vw;height:100vh}
.tv-head,.tv-time,.tv-rows{background:var(--panel);box-sizing:border-box}
.tv-head{grid-area:head;display:flex;align-items:center;gap:${u(1.2)};padding:${u(2)} ${u(2.2)} ${u(0.6)}}
.tv-head img{height:${u(4.2)};max-width:${u(9)};object-fit:contain;flex:none}
.tv-name{font-size:${u(2.1)};font-weight:600;line-height:1.2}
.tv-address{font-size:${u(1.15)};color:var(--muted);margin-top:${u(0.3)}}
.tv-time{grid-area:time;padding:${u(0.6)} ${u(2.2)}}
.tv-clock{font-size:${u(6)};font-weight:600;line-height:1;font-variant-numeric:tabular-nums}
.tv-date{font-size:${u(1.35)};color:var(--soft);line-height:1.5;margin-top:${u(0.8)}}
.tv-rows{grid-area:rows;display:flex;flex-direction:column;gap:${u(0.2)};padding:${u(0.8)} ${u(2.2)} ${u(2)}}
.tv-row{display:flex;justify-content:space-between;align-items:baseline;padding:${u(0.55)} ${u(1.1)};border-radius:${u(0.8)};font-size:${u(1.75)};color:var(--soft);font-variant-numeric:tabular-nums}
.tv-row b{font-weight:inherit}
.tv-row.on{background:var(--accent);color:var(--accent-fg);font-weight:600}
.tv-stage{grid-area:stage;position:relative;overflow:hidden;min-height:0}
.tv-slide{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;border:0;background:#000}
.tv-slide.tv-art{object-fit:cover;background:none}
.tv-text{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;gap:${u(1.6)};padding:${u(8)} ${u(5)} ${u(4)};background:var(--bg)}
.tv-text h2{font-size:${u(4.2)};line-height:1.15;margin:0;color:var(--accent)}
.tv-text p{font-size:${u(2.4)};line-height:1.45;margin:0;color:var(--fg);white-space:pre-line}
.tv-info{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;gap:${u(1.2)};padding:${u(7)} ${u(5)} ${u(4)};background:var(--bg);box-sizing:border-box}
.tv-info h2{font-size:${u(3.4)};line-height:1.15;margin:0;color:var(--accent)}
.tv-info .sub{font-size:${u(1.9)};color:var(--muted)}
.tv-list{display:grid;gap:${u(0.7)};margin-top:${u(0.8)}}
.tv-li{display:flex;justify-content:space-between;align-items:baseline;gap:${u(2)};font-size:${u(2.1)};padding-bottom:${u(0.6)};border-bottom:1px solid var(--line)}
.tv-li span{color:var(--soft)}
.tv-li b{font-weight:600;text-align:right}
.tv-li.total b{color:var(--accent);font-size:${u(2.6)}}
.tv-li .in{color:var(--accent)}
.tv-quote p{font-size:${u(3.4)};line-height:1.35;margin:0}
.tv-quote small{font-size:${u(2)};color:var(--muted)}
.tv-poster{display:grid;grid-template-columns:auto 1fr;gap:${u(3)};align-items:center}
.tv-poster img{max-height:${u(30)};max-width:${u(24)};object-fit:contain}
.tv-full .tv-stage{position:fixed;inset:0;z-index:2}
.tv-full .tv-ticker{position:fixed;left:0;right:0;bottom:0;z-index:3}
.tv-top{position:absolute;left:${u(3)};right:${u(3)};top:${u(2.2)};display:flex;justify-content:space-between;align-items:center;gap:${u(2)}}
.tv-next{font-size:${u(1.6)};color:var(--soft);background:var(--glass);padding:${u(0.6)} ${u(1.2)};border-radius:${u(0.8)}}
.tv-next b{color:var(--accent)}.tv-next span{font-size:${u(2.3)};color:var(--fg);margin-left:${u(0.8)};font-variant-numeric:tabular-nums}
.tv-chip{font-size:${u(1.1)};padding:${u(0.35)} ${u(1)};border-radius:99em;border:1px solid var(--line);background:var(--glass);color:var(--soft);white-space:nowrap}
.tv-caption{position:absolute;left:${u(3)};bottom:${u(2.8)};max-width:60%;background:var(--glass);padding:${u(1.4)} ${u(2)};border-radius:${u(1)}}
.tv-caption small{display:block;font-size:${u(1.15)};letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin-bottom:${u(0.6)}}
.tv-caption strong{font-size:${u(2.8)};line-height:1.2}
.tv-syuruq{position:absolute;left:${u(3)};right:${u(3)};bottom:${u(2.8)};background:var(--accent);color:var(--accent-fg);padding:${u(1.2)} ${u(2)};border-radius:${u(1)};font-size:${u(2)};font-weight:600}
.tv-ticker{grid-area:ticker;height:${u(4.2)};background:var(--accent);color:var(--accent-fg);font-size:${u(1.7)};display:flex;align-items:center;font-weight:500;white-space:nowrap;overflow:hidden}
.tv-ticker>span{padding:0 ${u(2)};overflow:hidden;text-overflow:ellipsis}
.tv-ticker>span.run{display:inline-block;padding-left:100%;overflow:visible;animation:tv-marquee var(--dur) linear infinite}
.tv-ticker b{font-weight:700;margin-right:.4em}.tv-ticker i{font-style:normal;opacity:.55;margin:0 1.2em}
@keyframes tv-marquee{to{transform:translateX(-100%)}}

.l-sidebar{grid-template-columns:31vw 1fr;grid-template-rows:auto auto 1fr auto;grid-template-areas:"head stage" "time stage" "rows stage" "rows ticker"}
.l-bottom{grid-template-columns:1fr auto;grid-template-rows:auto 1fr auto auto;grid-template-areas:"head time" "stage stage" "rows rows" "ticker ticker"}
.l-bottom .tv-head{padding-bottom:${u(1.6)}}
.l-bottom .tv-time{display:flex;align-items:center;gap:${u(1.6)};text-align:right}
.l-bottom .tv-clock{font-size:${u(4.4)};order:2}.l-bottom .tv-date{margin:0;font-size:${u(1.2)}}
.l-bottom .tv-rows,.l-portrait .tv-rows{flex-direction:row;padding:${u(0.8)} ${u(1.6)};gap:${u(0.6)}}
.l-bottom .tv-row,.l-portrait .tv-row{flex:1;flex-direction:column;align-items:center;gap:${u(0.2)};font-size:${u(1.3)};padding:${u(0.6)} 0}
.l-bottom .tv-row b,.l-portrait .tv-row b{font-size:${u(2.4)};font-weight:600}
.l-portrait{grid-template-columns:1fr;grid-template-rows:auto auto 1fr auto auto;grid-template-areas:"head" "time" "stage" "rows" "ticker"}
.l-portrait .tv-head{justify-content:center;text-align:center;padding-top:${u(2.4)}}
.l-portrait .tv-time{text-align:center;padding-bottom:${u(1.6)}}
.l-portrait .tv-clock{font-size:${u(7)}}
.l-portrait .tv-rows{flex-wrap:wrap}.l-portrait .tv-row{flex:1 0 22%;font-size:${u(1.2)}}
.l-portrait .tv-caption{max-width:none;right:${u(3)}}

.tv-phase{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:${u(1.6)};background:var(--bg);padding:0 ${u(6)}}
.tv-phase small{font-size:${u(1.8)};letter-spacing:.1em;text-transform:uppercase;color:var(--accent)}
.tv-phase h1{font-size:${u(5.4)};margin:0;line-height:1.1}
.tv-phase .count{font-size:${u(13)};font-weight:700;line-height:1;font-variant-numeric:tabular-nums;color:var(--accent)}
.tv-phase p{font-size:${u(2.2)};margin:0;color:var(--soft);max-width:80%}
.tv-phase .imam{font-size:${u(3)};font-weight:600;max-width:90%;overflow-wrap:anywhere}
.tv-phase .clock{font-size:${u(2.6)};color:var(--muted);font-variant-numeric:tabular-nums}
.tv-phase.dark{background:#000;color:#555}.tv-phase.dark .clock{color:#3a3a3a;font-size:${u(3)}}
.tv-phase.dark h1{color:#4a4a4a;font-size:${u(3.4)}}
.tv-sleep{position:fixed;inset:0;background:#000;cursor:none}
.tv-sleep .clock{position:absolute;transform:translate(-50%,-50%);font-size:${u(2.4)};color:#2e2e2e;font-variant-numeric:tabular-nums}
.tv-li small{display:block;font-size:.75em;color:var(--muted);font-weight:400}
.tv-test{position:fixed;top:${u(1.2)};left:50%;transform:translateX(-50%);background:#B3261E;color:#fff;font-size:${u(1.3)};padding:${u(0.4)} ${u(1.2)};border-radius:99em}
.tv-sound{position:fixed;bottom:${u(4.5)};left:50%;transform:translateX(-50%);max-width:80vw;text-align:center;background:#B3261E;color:#fff;font-size:${u(1.1)};padding:${u(0.4)} ${u(1.2)};border-radius:${u(0.6)}}

.tv-warn{position:fixed;inset:0;background:#2A1210;color:#F3EDE0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3vh;text-align:center;padding:0 8vw}
.tv-warn h1{font-size:${u(4.6)};margin:0}.tv-warn p{font-size:${u(2)};margin:0;color:#F1D6CF;max-width:70vw}
.tv-pair{position:fixed;inset:0;background:var(--bg);display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:${u(6)};padding:0 8vw}
.tv-pair h1{font-size:${u(3.4)};margin:0 0 ${u(1.2)}}.tv-pair p{font-size:${u(1.8)};margin:0 0 ${u(0.9)};color:var(--soft);max-width:${u(46)}}
.tv-pair .code,.tv-pair-badge .code{font-variant-numeric:tabular-nums;letter-spacing:.12em;color:var(--accent);font-weight:700}
.tv-pair .code{font-size:${u(7)};margin:${u(1.8)} 0}
.tv-pair svg{width:${u(26)};height:${u(26)};border-radius:${u(1)}}
.tv-pair-badge{position:fixed;right:${u(2)};top:${u(6)};display:flex;gap:${u(1.5)};align-items:center;background:var(--glass);border:1px solid var(--accent);border-radius:${u(1)};padding:${u(1.2)} ${u(1.6)};max-width:${u(40)}}
.tv-pair-badge svg{width:${u(9)};height:${u(9)};flex:none}.tv-pair-badge p{margin:0;font-size:${u(1.2)};color:var(--soft)}.tv-pair-badge .code{font-size:${u(2.6)}}
`
