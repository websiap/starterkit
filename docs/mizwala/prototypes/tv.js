// The TV screen of the prototype. One unit (u) is 1% of the longer side, as in the app. State comes from the query
// string, from the picker page (postMessage), or from the TV remote: left/right template, up/down colour, OK moment.
(() => {
const u = n => `calc(var(--u)*${n})`
const PAL = {
  zaitun: { bg: '#0F1A16', tile: '#1B2B25', fg: '#F6F1E6', soft: '#CFC9B8', accent: '#E0B252', on: '#14201C', line: '#33463E', sky1: '#17332B', sky2: '#C98F3C', hill: '#0B1512' },
  malam: { bg: '#0A1120', tile: '#15203A', fg: '#F2F6FC', soft: '#BECADD', accent: '#7CC0FF', on: '#081222', line: '#2B3A59', sky1: '#0E1B3C', sky2: '#4B79B8', hill: '#060B16' },
  pasir: { bg: '#E9E1D1', tile: '#FFFDF8', fg: '#18231E', soft: '#4A554E', accent: '#14613F', on: '#FFFFFF', line: '#D8CFBC', sky1: '#9CC4C4', sky2: '#F6DDAE', hill: '#2C5A48' },
  kontras: { bg: '#000000', tile: '#141414', fg: '#FFFFFF', soft: '#D6D6D6', accent: '#FFD23F', on: '#000000', line: '#3A3A3A', sky1: '#101010', sky2: '#6B5A1C', hill: '#000000' },
  // Neutral: white is the accent; `mark` (text on it: `mon`) is the one small touch of colour. Other palettes have no mark and use their accent.
  monokrom: { bg: '#0A0A0A', tile: '#181818', fg: '#F5F5F5', soft: '#BDBDBD', accent: '#EDEDED', on: '#0A0A0A', line: '#333333', sky1: '#141414', sky2: '#5A5A5A', hill: '#050505', mark: '#FF7A33', mon: '#0A0A0A' },
}
for (const p of Object.values(PAL)) p.ink = p.accent
// Colourful palettes: every prayer has its own colour, and the accent (countdown, titles, full-screen phases) takes the
// colour of the prayer under way or coming next. k: per prayer [fill when next, text on it, accent as text, fill when not next, text on it].
const MULTI = {
  pelangi: { base: { bg: '#10131F', tile: '#1D2236', fg: '#FFFFFF', soft: '#CDD3E6', line: '#363D5C', hill: '#0A0C16', m: '#0D5F57', mt: '#FFFFFF' },
    k: [['#86BDFF', '#0B1020', '#86BDFF', '#1E4FA3', '#FFFFFF'], ['#FFD23F', '#0B1020', '#FFD23F', '#7D5200', '#FFFFFF'], ['#FF9F57', '#0B1020', '#FF9F57', '#9C3D0D', '#FFFFFF'], ['#FF8FB4', '#0B1020', '#FF8FB4', '#A01B50', '#FFFFFF'], ['#C6ABFF', '#0B1020', '#C6ABFF', '#5631A8', '#FFFFFF']],
    sky: [['#142A66', '#6FA0E8'], ['#1B5C8C', '#F0C95A'], ['#6B2E4A', '#F09A4A'], ['#3E1B5C', '#F0719A'], ['#130F38', '#6E4CC4']] },
  ceria: { base: { bg: '#FFF7EA', tile: '#FFFFFF', fg: '#1C1B2E', soft: '#4C4A63', line: '#E4DCCB', hill: '#33305C', m: '#C4EDE5', mt: '#0B4A43' },
    k: [['#1F5FE0', '#FFFFFF', '#1B52C4', '#D3E4FF', '#12357F'], ['#FFC21A', '#1C1B2E', '#7A5000', '#FFEBA8', '#5C3C00'], ['#FF8A3D', '#1C1B2E', '#A33F0C', '#FFD9BD', '#7A2D05'], ['#D32463', '#FFFFFF', '#B81C55', '#FFD0DE', '#861039'], ['#7A3FE0', '#FFFFFF', '#6430C4', '#E4D7FF', '#43208A']],
    sky: [['#7FB0F5', '#FFE1C2'], ['#6CC5EE', '#FFF0B8'], ['#8CC7E0', '#FFBE85'], ['#8B6BC9', '#FF9FA8'], ['#4C3FA0', '#B79CF0']] },
  langit: { base: { fg: '#FFFFFF', soft: '#E3E7F5' },
    k: [['#A9D0FF', '#0A1638', '#A9D0FF'], ['#FFE066', '#0A2A40', '#FFE066'], ['#FFC078', '#3A1500', '#FFC078'], ['#FFB0C4', '#3A0A2A', '#FFB0C4'], ['#CDB8FF', '#140C3C', '#CDB8FF']],
    // per prayer: background from, to, tile, line, hill
    day: [['#0A1440', '#2A459C', '#101E55', '#33468A', '#070D2C'], ['#084A73', '#0C5E88', '#08395A', '#2A6B92', '#052A42'], ['#6B2A05', '#8A3D0A', '#4E1F04', '#8F4A1C', '#381503'], ['#3B1150', '#8E2341', '#48133F', '#7C3168', '#26082E'], ['#0A0828', '#3D2390', '#1A1250', '#40328A', '#060418']],
    sky: [['#0A1440', '#6C8BE0'], ['#0F6E9E', '#A8D8E8'], ['#8A3A10', '#FFB45C'], ['#4A1259', '#F0607A'], ['#0A0828', '#5B3CC0']] },
}
const vars = o => Object.entries(o).map(([a, b]) => `--${a}:${b}`).join(';')
const multi = Object.entries(MULTI).map(([id, p]) => `#tv.p-${id}{${vars(p.base)}}` + p.k.map((c, i) => {
  const d = p.day && p.day[i]
  return `#tv.p-${id}.n${i}{${vars({ accent: c[0], on: c[1], ink: c[2], sky1: p.sky[i][0], sky2: p.sky[i][1], ...(d && { bg: `linear-gradient(160deg,${d[0]},${d[1]})`, tile: d[2], line: d[3], hill: d[4] }) })}}` +
    (c[3] ? `#tv.p-${id} .k${i}{background:${c[3]};color:${c[4]}}#tv.p-${id} .k${i}.on{background:${c[0]};color:${c[1]}}` : '')
}).join('')).join('\n') + ['pelangi', 'ceria'].map(id => `#tv.p-${id} .pr.minor{background:var(--m);color:var(--mt)}#tv.p-${id} .pr[class*=" k"] em,#tv.p-${id} .pr[class*=" k"] small,#tv.p-${id} .pr.minor em{color:inherit}#tv.p-${id} .pr em{font-weight:600}
#tv.p-${id}.t-klasik .list,#tv.p-${id}.t-klasik .pr{margin-bottom:0}#tv.p-${id}.t-klasik .list .pr[class*=" k"]{margin:${u(.2)} 0}`).join('\n')
const css = `
*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;background:#000}
#tv{--u:1vmax;position:fixed;inset:0;background:var(--bg);color:var(--fg);font-family:Roboto,system-ui,-apple-system,'Segoe UI',sans-serif;font-variant-numeric:tabular-nums;line-height:1.1}
${Object.entries(PAL).map(([k, v]) => `#tv.p-${k}{${Object.entries(v).map(([a, b]) => `--${a}:${b}`).join(';')}}`).join('\n')}
${multi}
.scr{position:absolute;inset:${u(-.35)};display:flex;flex-direction:column}
.body{flex:1;min-height:0;position:relative}
/* The mosque's name keeps one size and one line. A longer one rests, glides to its end, rests, and glides back. */
.name{flex:none;max-width:100%;font-weight:700;white-space:nowrap;overflow:hidden;line-height:1.2}.name span{display:inline-block}
.name.long{text-align:left;-webkit-mask-image:linear-gradient(90deg,#000 94%,transparent);mask-image:linear-gradient(90deg,#000 94%,transparent)}.name.long span{padding-right:${u(2.5)};animation:glide var(--t) ease-in-out infinite}
@keyframes glide{0%,22%{transform:none}47%,72%{transform:translateX(var(--d))}97%,to{transform:none}}
.soft{color:var(--soft)}.clock,.count{font-weight:700;line-height:1;letter-spacing:-.02em;white-space:nowrap}
.event{display:inline-block;color:var(--mark,var(--ink));font-weight:600}
.tick{flex:none;height:${u(4.6)};background:var(--tile);color:var(--fg);font-size:${u(2.3)};display:flex;align-items:center;overflow:hidden;white-space:nowrap}
.tick span{display:inline-block;padding-left:100%;animation:run 38s linear -9s infinite}.tick i{color:var(--mark,var(--ink));font-style:normal;margin:0 1.2em}
@keyframes run{to{transform:translateX(-100%)}}
.pr{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${u(.7)};white-space:nowrap}
.pr em{font-style:normal;font-size:${u(2.2)};font-weight:500;color:var(--soft)}.pr b{font-size:${u(4.4)};line-height:1;letter-spacing:-.03em}.pr small{font-size:${u(1.75)};color:var(--soft)}
.pr.on{background:var(--accent);color:var(--on)}.pr.on em,.pr.on small{color:var(--on)}
.pr.minor b{font-size:${u(2.9)}}.pr.minor div{display:flex;flex-direction:column;align-items:center;gap:${u(.2)}}.pr.minor em{font-size:${u(1.6)}}
/* slides: sizes in em, so each template sets one font size */
.slide{position:relative;overflow:hidden;height:100%;font-size:${u(2.6)}}
.slide .in{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;padding:1.2em 1.4em}
.slide h2{font-size:1.5em;margin:0 0 .5em;color:var(--ink);line-height:1.1}.slide .row{display:flex;justify-content:space-between;gap:1em;padding:.42em 0;border-top:1px solid var(--line)}.slide .row b{white-space:nowrap}
.slide .row.total{font-size:1.25em}.slide .row.total b{color:var(--ink)}.slide .q{font-size:1.3em;line-height:1.3;font-weight:600;margin:0 0 .6em}
.slide .cap{position:absolute;left:1em;bottom:1em;background:var(--tile);padding:.7em 1em;border-radius:.5em}.slide .cap small{display:block;color:var(--ink);font-weight:600;font-size:.75em;margin-bottom:.35em}.slide .cap b{font-size:1.2em}
.slide svg{position:absolute;inset:0;width:100%;height:100%}

/* Mozaik */
.t-mozaik .body{display:grid;gap:${u(1.1)};padding:${u(2.2)} ${u(3)} ${u(1.2)};grid-template-columns:43fr 50fr;grid-template-rows:19.4fr 14.8fr 12.2fr}
.tile{background:var(--tile);border-radius:${u(1.6)};overflow:hidden;min-width:0;min-height:0}
.t-mozaik .a{padding:0 ${u(2.4)};display:flex;flex-direction:column;justify-content:center;gap:${u(.7)}}.t-mozaik .a .name{font-size:${u(2.2)}}.t-mozaik .a .clock{font-size:${u(7.4)}}.t-mozaik .a .soft,.t-mozaik .a .event{font-size:${u(1.7)}}
.t-mozaik .b{background:var(--accent);color:var(--on);padding:0 ${u(2.4)};display:flex;flex-direction:column;justify-content:center;gap:${u(1.1)}}.t-mozaik .b em{font-style:normal;font-size:${u(3)};font-weight:600}.t-mozaik .b .count{font-size:${u(8.6)}}
.t-mozaik .c{grid-column:2;grid-row:1/3}.t-mozaik .c .slide{font-size:${u(2.35)}}
.t-mozaik .d{grid-column:1/-1;display:grid;grid-template-columns:repeat(6,1fr);gap:${u(1.1)}}
.t-mozaik.near .ls.body,.t-mozaik.bare .ls.body{grid-template-columns:36fr 57fr}.t-mozaik.near .ls .a,.t-mozaik.bare .ls .a{grid-row:1/3}.t-mozaik.near .ls .b,.t-mozaik.bare .ls .b{grid-column:2;grid-row:1/3}
.t-mozaik.near .ls .b .count,.t-mozaik.bare .ls .b .count{font-size:${u(16)}}.t-mozaik.bare.hr .ls .b .count{font-size:${u(12)}}.t-mozaik.near .ls .b em,.t-mozaik.bare .ls .b em{font-size:${u(4.4)}}.t-mozaik.near .ls .a .clock,.t-mozaik.bare .ls .a .clock{font-size:${u(9.5)}}
.t-mozaik .pt.body{grid-template-columns:1fr;grid-template-rows:20fr 16fr 27fr 25fr;padding:${u(3)} ${u(2.8)} ${u(1.4)}}.t-mozaik .pt .c{grid-column:1;grid-row:3}.t-mozaik .pt .d{grid-template-columns:repeat(3,1fr)}
.t-mozaik .pt .a .clock{font-size:${u(8.2)}}.t-mozaik .pt .b .count{font-size:${u(9.8)}}.t-mozaik .pt .c .slide{font-size:${u(2.2)}}
.t-mozaik.near .pt.body,.t-mozaik.bare .pt.body{grid-template-rows:20fr 40fr 25fr}.t-mozaik.near .pt .b .count,.t-mozaik.bare .pt .b .count{font-size:${u(13.5)}}.t-mozaik.bare.hr .pt .b .count{font-size:${u(10.4)}}.t-mozaik.near .pt .b em,.t-mozaik.bare .pt .b em{font-size:${u(4.6)}}

/* Panggung */
.t-panggung .bg{position:absolute;inset:0}.t-panggung .slide{height:100%;font-size:${u(2.7)}}.t-panggung .slide .in{padding:${u(14)} ${u(7)} ${u(16)}}.t-panggung .slide .cap{left:${u(3)};bottom:${u(16)}}
.t-panggung .top,.t-panggung .bot{position:absolute;left:${u(3)};right:${u(3)};background:var(--tile);border-radius:${u(1.6)};overflow:hidden}
.t-panggung .top{top:${u(2.2)};display:flex;align-items:center;justify-content:space-between;gap:${u(3)};padding:${u(1.3)} ${u(2.2)}}
.t-panggung .top>div:first-child{flex:1;min-width:0}.t-panggung .top .name{font-size:${u(2.7)}}.t-panggung .top .soft{font-size:${u(1.8)};margin-top:${u(.5)}}.t-panggung .top .mid{flex:none;text-align:right;font-size:${u(1.9)};line-height:1.45;margin-left:auto;white-space:nowrap}.t-panggung .top .clock{font-size:${u(6.6)}}
.t-panggung .bot{bottom:${u(1.2)};display:grid;grid-template-columns:23.5fr repeat(5,14.1fr);height:${u(12.6)}}
.t-panggung .cd{display:flex;flex-direction:column;justify-content:center;gap:${u(.9)};padding:0 ${u(2)};background:var(--accent);color:var(--on)}.t-panggung .cd em{font-style:normal;font-weight:600;font-size:${u(2.3)}}.t-panggung .cd .count{font-size:${u(6)}}.t-panggung.hr .ls .cd .count{font-size:${u(4.5)}}
.t-panggung .pr{border-left:1px solid var(--line)}.t-panggung .pr.on{background:none;color:var(--ink)}.t-panggung .pr.on em,.t-panggung .pr.on small{color:var(--ink)}
.t-panggung .big{position:absolute;left:${u(3)};right:${u(3)};top:${u(14)};bottom:${u(15)};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${u(1.4)};background:var(--accent);color:var(--on);border-radius:${u(1.6)}}.t-panggung .big em{font-style:normal;font-size:${u(3.8)};font-weight:600}.t-panggung .big .count{font-size:${u(15)}}
.t-panggung.near .ls .bot{grid-template-columns:repeat(5,1fr)}
.t-panggung .pt .top{flex-wrap:wrap;gap:${u(1)} ${u(2)}}.t-panggung .pt .top>div:first-child{flex:1 0 100%}.t-panggung .pt .top .mid{font-size:${u(1.55)}}.t-panggung .pt .top .clock{font-size:${u(6.3)};order:-1}.t-panggung .pt .top>div:first-child{order:-2}
.t-panggung .pt .bot{grid-template-columns:repeat(3,1fr);grid-template-rows:${u(12)} ${u(11)} ${u(11)};height:auto}.t-panggung .pt .cd{grid-column:1/-1;align-items:center}.t-panggung .pt .cd .count{font-size:${u(7.4)}}.t-panggung .pt .pr{border-top:1px solid var(--line)}
.t-panggung .pt .slide{font-size:${u(2.2)}}.t-panggung .pt .slide .in{padding:${u(20)} ${u(4)} ${u(37)}}.t-panggung .pt .slide .cap{bottom:${u(37)}}
.t-panggung .pt .big{top:${u(21)};bottom:${u(26)}}.t-panggung .pt .big .count{font-size:${u(14)}}.t-panggung.near .pt .bot{grid-template-rows:${u(11)} ${u(11)}}

/* Fokus: tiles, with Terbit, a progress line, and quiet seconds. Sizes leave room for wide system fonts (San Francisco, DejaVu). */
.t-fokus .body{display:flex;flex-direction:column;padding:${u(2.6)} ${u(3.4)} ${u(1.1)}}
.t-fokus .hd{display:flex;justify-content:space-between;align-items:flex-start;gap:${u(4)};font-size:${u(2.1)};line-height:1.35}.t-fokus .hd>div:first-child{flex:1;min-width:0}.t-fokus .hd .name{font-size:${u(2.7)}}.t-fokus .hd>div:last-child{text-align:right;white-space:nowrap}
.t-fokus .main{flex:1;min-height:0;display:flex;align-items:center;justify-content:space-between;gap:${u(3)}}.t-fokus .main .clock{font-size:${u(18.5)};letter-spacing:-.04em;margin-left:${u(-.8)}}
.t-fokus .nx{flex:none;width:${u(36)};background:var(--tile);border-radius:${u(1.6)};padding:${u(2)} ${u(2.4)} ${u(2.4)}}.t-fokus .nx em{display:block;font-style:normal;font-size:${u(2.8)};font-weight:600;margin-bottom:${u(1)}}.t-fokus .nx .count{font-size:${u(10)}}.t-fokus.hr .ls .nx .count{font-size:${u(7.3)}}
.t-fokus .count i{font-style:normal;color:var(--soft)}.t-fokus.near .count i{color:inherit}
.t-fokus .prog{height:${u(.6)};border-radius:${u(.3)};background:var(--line);overflow:hidden;margin-top:${u(1.7)}}.t-fokus .prog div{height:100%;border-radius:inherit;background:var(--mark,var(--ink))}
.t-fokus.near .main{flex-direction:row-reverse}.t-fokus.near .ls .nx{width:${u(56)};padding:${u(1.3)} ${u(2.4)} ${u(1.7)}}.t-fokus.near .nx .count{font-size:${u(17)};letter-spacing:-.04em}.t-fokus.near .nx em{font-size:${u(3.6)};margin-bottom:${u(.6)}}.t-fokus.near .ls .prog{margin-top:${u(1)}}.t-fokus.near .main .clock{font-size:${u(11)};margin:0}
.t-fokus .ps{display:grid;grid-template-columns:1fr .78fr repeat(4,1fr);gap:${u(.8)}}.t-fokus .pr{height:${u(12.4)};align-items:flex-start;padding:0 ${u(1.2)};border-radius:${u(1.4)}}.t-fokus .pr b{font-size:${u(4.4)}}
.t-fokus .pr.sun b{color:var(--soft)}.t-fokus .ls .pr.sun b{font-size:${u(3.2)};line-height:${u(4.4)}}.t-fokus .pr small:empty::after{content:'\\00a0'}
.t-fokus .tick{margin:0 ${u(3.4)} ${u(2)};border-radius:${u(1.4)};height:${u(5)}}.t-fokus .tick::before{content:'Info';position:relative;z-index:1;flex:none;align-self:stretch;display:flex;align-items:center;padding:0 ${u(1.6)};font-weight:700;background:var(--mark,var(--accent));color:var(--mon,var(--on))}
.t-fokus .pt.body{padding-left:${u(3)};padding-right:${u(3)}}.t-fokus .pt.body+.tick{margin-left:${u(3)};margin-right:${u(3)}}.t-fokus .pt .hd{flex-direction:column;align-items:center;text-align:center;gap:${u(.6)}}.t-fokus .pt .hd>div:first-child{flex:none;max-width:100%}.t-fokus .pt .hd>div:last-child{text-align:center}
.t-fokus .pt .main{flex-direction:column;justify-content:space-evenly;gap:0}.t-fokus .pt .main .clock{font-size:${u(15.4)};margin:0}.t-fokus .pt .nx{width:100%}.t-fokus.near .pt .main{flex-direction:column-reverse}.t-fokus.near .pt .nx .count{font-size:${u(15.4)}}.t-fokus.near .pt .main .clock{font-size:${u(10)}}
.t-fokus .pt .ps{grid-template-columns:1fr;gap:${u(.6)}}.t-fokus .pt .pr{height:${u(5.9)};display:grid;grid-template-columns:1fr auto ${u(13)};align-items:center;padding:0 ${u(2)}}.t-fokus .pt .pr em{font-size:${u(3)}}.t-fokus .pt .pr b{font-size:${u(4.6)}}.t-fokus .pt .pr small{text-align:right}

/* Klasik, and "kini": the sizes of the app today, for comparison */
.t-klasik .body,.t-kini .body{display:grid;grid-template-columns:${u(37)} 1fr}
.t-klasik .side{background:var(--tile);padding:${u(2)} ${u(2)} ${u(1)} ${u(3)};display:flex;flex-direction:column;min-height:0}
.t-klasik .side .clock{font-size:${u(9)}}.t-klasik .side .soft{font-size:${u(1.8)};line-height:1.4;margin:${u(.8)} 0}
.list{flex:1;display:flex;flex-direction:column;justify-content:space-between;margin:0 ${u(-1)}}.list .pr{flex:1;display:grid;grid-template-columns:1fr auto ${u(7.4)};padding:0 ${u(1)};border-radius:${u(.9)};align-items:center}.list .pr em{font-size:${u(2.7)}}.list .pr b{font-size:${u(4)}}.list .pr small{text-align:right;font-size:${u(1.6)}}.list .pr.min b{font-size:${u(2.7)};color:var(--soft)}.list .pr.min em{font-size:${u(2)}}
.t-klasik .right{display:flex;flex-direction:column;min-width:0;min-height:0}.t-klasik .hd{display:flex;align-items:center;justify-content:space-between;gap:${u(2)};padding:${u(2)} ${u(3)} ${u(1.3)} ${u(2.4)}}.t-klasik .hd>div:first-child{flex:1;min-width:0}.t-klasik.near .hd>div:first-child{flex:none;max-width:100%}.t-klasik .hd .name{font-size:${u(2.5)}}.t-klasik .hd .event{font-size:${u(1.8)};margin-top:${u(.6)}}
.t-klasik .nx{flex:none;text-align:right}.t-klasik .nx em{display:block;font-style:normal;font-size:${u(2)};font-weight:600;margin-bottom:${u(.5)}}.t-klasik .nx .count{font-size:${u(6)};color:var(--ink)}
.t-klasik.hr .pt .nx .count{font-size:${u(5)}}
.t-klasik .stage{flex:1;min-height:0}.t-klasik.near .ls .hd{flex:1;flex-direction:column;justify-content:center;align-items:center;text-align:center}.t-klasik.near .ls .nx{text-align:center}.t-klasik.near .ls .nx em{font-size:${u(4)}}.t-klasik.near .ls .nx .count{font-size:${u(17)}}
.t-klasik .pt.body{grid-template-columns:1fr;grid-template-rows:auto 1fr}.t-klasik .pt .side{padding:${u(2.8)} ${u(3.4)} ${u(1)};height:${u(56)}}.t-klasik .pt .side .clock{font-size:${u(12)};text-align:center}.t-klasik .pt .side .soft{text-align:center;font-size:${u(2)}}.t-klasik .pt .list .pr b{font-size:${u(4.4)}}.t-klasik .pt .list .pr.min b{font-size:${u(3)}}.t-klasik .pt .list .pr small{font-size:${u(1.8)}}.t-klasik .pt .list .pr{grid-template-columns:1fr auto ${u(11)}}
.t-klasik .pt .slide{font-size:${u(2.1)}}.t-klasik.near .pt .hd{flex:1;flex-direction:column;justify-content:center}.t-klasik.near .pt .nx{text-align:center}.t-klasik.near .pt .nx em{font-size:${u(3.6)}}.t-klasik.near .pt .nx .count{font-size:${u(14)}}
.t-kini .body{grid-template-columns:31% 1fr}.t-kini .side{background:var(--tile);padding:${u(2)} ${u(2.2)}}.t-kini .name{font-size:${u(2.1)}}.t-kini .clock{font-size:${u(6)};margin:${u(1.4)} 0 ${u(.8)}}.t-kini .soft{font-size:${u(1.35)};line-height:1.5}
.t-kini .list{display:block;margin-top:${u(1.4)}}.t-kini .list .pr{grid-template-columns:1fr auto;padding:${u(.55)} ${u(1.1)}}.t-kini .list .pr em,.t-kini .list .pr b,.t-kini .list .pr.min em,.t-kini .list .pr.min b{font-size:${u(1.75)};font-weight:400}.t-kini .list .pr small{display:none}
.t-kini .stage{position:relative;min-width:0}.t-kini .nx{position:absolute;z-index:1;left:${u(3)};top:${u(2.2)};font-size:${u(1.6)};background:var(--tile);padding:${u(.6)} ${u(1.2)};border-radius:${u(.8)}}.t-kini .nx .count{font-size:${u(2.3)};margin-left:${u(.8)}}.t-kini .nx em{font-style:normal}
.t-kini .pt.body{grid-template-columns:1fr;grid-template-rows:auto 1fr}

/* full-screen phases, shared by every template */
.ph{position:absolute;inset:0;background:var(--bg);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:${u(1.8)};padding:0 ${u(5)}}
.ph em{font-style:normal;font-size:${u(3.2)};font-weight:600;color:var(--ink)}.ph h1{margin:0;font-size:${u(7)}}.ph .count{font-size:${u(20)};color:var(--ink)}.ph .im{font-size:${u(3.8)};font-weight:600}.ph p{margin:0;font-size:${u(3)};color:var(--soft)}.ph .clock{font-size:${u(4)};color:var(--soft)}
.ph.adzan{background:var(--accent);color:var(--on)}.ph.adzan em,.ph.adzan p,.ph.adzan .clock{color:var(--on)}.ph.adzan h1{font-size:${u(14)}}
/* a whole white screen would dazzle a dark hall at Subuh */
#tv.p-monokrom .ph.adzan{background:var(--bg);color:var(--fg)}#tv.p-monokrom .ph.adzan em,#tv.p-monokrom .ph.adzan .clock{color:var(--mark)}#tv.p-monokrom .ph.adzan p{color:var(--soft)}
.ph.pt .count{font-size:${u(16)}}.ph.pt.adzan h1{font-size:${u(10)}}
.ph.sholat{background:#000}.ph.sholat .clock{color:#444;font-size:${u(4)}}
.hint{position:fixed;left:50%;top:${u(2)};transform:translateX(-50%);background:#000;color:#fff;border:1px solid #888;font-size:${u(1.7)};padding:${u(1)} ${u(2)};border-radius:${u(1)};z-index:9;white-space:nowrap}
`
const el = document.createElement('style'); el.textContent = css; document.head.appendChild(el)

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const q = new URLSearchParams(location.search)
const has = (list, v) => list.some(x => x[0] === v)
const S = { t: q.get('t'), p: q.get('p'), s: q.get('s'), n: Number(q.get('n') ?? 2), long: q.has('long'), bare: q.has('bare') }
if (!has(D.templates, S.t) && S.t !== 'kini') S.t = 'mozaik'
if (!has(D.palettes, S.p)) S.p = 'zaitun'
if (!has(D.scenes, S.s)) S.s = 'biasa'
if (!D.prayers[S.n]) S.n = 2
const embedded = q.has('embed')
let base = Date.now(), slide = 0, sig = ''
// Scenes are written for Ashar; another prayer shifts them by the difference between the two adzan times.
const now = () => (D.sec(D.scenes.find(x => x[0] === S.s)[2]) + D.sec(D.prayers[S.n][1]) - D.sec(D.prayers[2][1]) + Math.floor((Date.now() - base) / 1000)) % 86400

// Own drawing: a mosque at dusk (sky, sun, domes, minarets, arcade).
const arches = Array.from({ length: 9 }, (_, i) => `<path d="M${318 + i * 74} 560v-62q0-34 25-52q25 18 25 52v62z" fill="var(--sky2)" opacity=".55"/>`).join('')
const minaret = x => `<path d="M${x} 560V250h34v310zM${x - 7} 330h48v12h-48zM${x} 250l17-58 17 58z" fill="var(--hill)"/>`
const ART = `<svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--sky1)"/><stop offset="1" stop-color="var(--sky2)"/></linearGradient></defs>
<rect width="1280" height="720" fill="url(#g)"/><circle cx="905" cy="330" r="92" fill="var(--accent)" opacity=".55"/>
<path d="M0 560q320-70 640-20t640-10v190H0z" fill="var(--hill)" opacity=".5"/><path d="M300 440h680v130H300z" fill="var(--hill)"/>
<path d="M520 440q-26-120 120-190q146 70 120 190zM634 250v-44h12v44z" fill="var(--hill)"/><path d="M372 440q-12-62 58-96q70 34 58 96zM792 440q-12-62 58-96q70 34 58 96z" fill="var(--hill)"/>
${minaret(250)}${minaret(996)}${arches}<path d="M0 556h1280v164H0z" fill="var(--hill)"/></svg>`
const slideHtml = () => {
  const s = D.slides[slide % D.slides.length]
  if (s.type === 'art') return `<div class="slide">${ART}<div class="cap"><small>${esc(s.small)}</small><b>${esc(s.title)}</b></div></div>`
  if (s.type === 'quote') return `<div class="slide"><div class="in"><p class="q">${esc(s.title)}</p><div class="soft">${esc(s.small)}</div></div></div>`
  return `<div class="slide"><div class="in"><h2>${esc(s.title)}</h2>${s.rows.map((r, i) => `<div class="row${s.total && i === s.rows.length - 1 ? ' total' : ''}"><span>${esc(r[0])}</span><b>${esc(r[1])}</b></div>`).join('')}</div></div>`
}
const iq = p => D.hm(D.sec(p[1]) + p[2] * 60)
const prayers = (at, cls = '') => D.prayers.map((p, i) => `<div class="pr ${cls} k${i}${i === at.next ? ' on' : ''}"><em>${p[0]}</em><b>${p[1]}</b><small>Iqomah ${iq(p)}</small></div>`).join('')
const minor = `<div class="pr tile minor">${D.minor.map(m => `<div><em>${m[0]}</em><b>${m[1]}</b></div>`).join('')}</div>`
const list = at => { const row = (n, t, on, small, c = '') => `<div class="pr${c && ' ' + c}${on ? ' on' : ''}"><em>${n}</em><b>${t}</b><small>${small}</small></div>`
  const p = D.prayers.map((x, i) => row(x[0], x[1], i === at.next, 'Iq. ' + iq(x), 'k' + i))
  return `<div class="list">${row(...D.minor[0], false, '', 'min')}${p[0]}${row(...D.minor[1], false, '', 'min')}${p.slice(1).join('')}</div>` }
const clock = '<div class="clock" data-clock></div>', count = '<div class="count" data-count></div>'

function screen(at, o) {
  const name = esc(S.long ? D.mosque.long : D.mosque.name), next = D.prayers[at.next][0], show = !S.bare && !at.near
  const nameEl = `<div class="name"><span>${name}</span></div>`, dates = `${D.date}<br>${D.hijri}`
  const stage = `<div class="slide-box" style="height:100%">${S.bare ? `<div class="slide">${ART}</div>` : slideHtml()}</div>`
  switch (S.t) {
    case 'mozaik': return `<div class="body ${o}"><div class="tile a">${nameEl}${clock}<div class="soft">${dates}</div><div class="event">${D.event}</div></div>
      <div class="tile b"><em>Menuju ${next}</em>${count}</div>${show ? `<div class="tile c">${stage}</div>` : ''}<div class="d">${minor}${prayers(at, 'tile')}</div></div>`
    case 'panggung': return `<div class="body ${o}"><div class="bg">${at.near ? `<div class="slide">${ART}</div>` : stage}</div>
      <div class="top"><div>${nameEl}<div class="soft">${D.mosque.address}</div></div><div class="mid">${dates}<br><span class="event">${D.event}</span></div>${clock}</div>
      ${at.near ? `<div class="big"><em>Menuju ${next}</em>${count}</div>` : ''}
      <div class="bot">${at.near ? '' : `<div class="cd"><em>Menuju ${next}</em>${count}</div>`}${prayers(at)}${o === 'pt' ? minor.replace(' tile', '') : ''}</div></div>`
    case 'fokus': { const cards = D.prayers.map((p, i) => `<div class="pr tile k${i}${i === at.next ? ' on' : ''}"><em>${p[0]}</em><b>${p[1]}</b><small>Iqomah ${iq(p)}</small></div>`)
      cards.splice(1, 0, `<div class="pr tile sun"><em>${D.minor[1][0]}</em><b>${D.minor[1][1]}</b><small></small></div>`)
      return `<div class="body ${o}"><div class="hd"><div>${nameEl}<div class="event">${D.event}</div></div><div>${D.date}<br><span class="soft">${D.hijri}</span></div></div>
      <div class="main">${clock}<div class="nx"><em>Menuju ${next}</em><div class="count" data-count="s"></div><div class="prog"><div data-passed></div></div></div></div><div class="ps">${cards.join('')}</div></div>` }
    case 'klasik': return `<div class="body ${o}"><div class="side">${clock}<div class="soft">${dates}</div>${list(at)}</div>
      <div class="right"><div class="hd"><div>${nameEl}<div class="event">${D.event}</div></div><div class="nx"><em>Menuju ${next}</em>${count}</div></div>${at.near ? '' : `<div class="stage">${stage}</div>`}</div></div>`
    default: return `<div class="body ${o}"><div class="side">${nameEl}<div class="clock" data-clock="s"></div><div class="soft">${dates}</div>${list(at)}</div><div class="stage"><div class="nx"><em>Menuju ${next}</em><span class="count" data-count></span></div>${stage}</div></div>`
  }
}
function phase(at, o) {
  const p = at.now === null ? '' : D.prayers[at.now][0]
  if (at.phase === 'menjelang') return `<div class="ph ${o}"><em>Menjelang adzan</em><h1>${p}</h1><div class="count" data-ends></div>${clock}</div>`
  if (at.phase === 'adzan') return `<div class="ph adzan ${o}"><em>Waktunya adzan</em><h1>${p}</h1><p>Mari jawab panggilan adzan</p>${clock}</div>`
  if (at.phase === 'iqomah') return `<div class="ph ${o}"><em>Menuju iqomah ${p}</em><div class="count" data-ends></div><div class="im">Imam: ${esc(D.imam)}</div><p>Luruskan dan rapatkan shaf</p></div>`
  return `<div class="ph sholat ${o}">${clock}</div>`
}
function draw(force) {
  const s = now(), at = D.at(s), o = innerHeight > innerWidth ? 'pt' : 'ls', root = document.getElementById('tv')
  const near = at.near && S.t !== 'kini'
  at.near = near
  const hr = at.left >= 3600
  const key = [S.t, S.p, S.long, S.bare, o, at.phase, at.next, near, hr].join()
  const redrawn = force || key !== sig
  if (redrawn) {
    sig = key
    root.className = `p-${S.p} n${at.now === null ? at.next : at.now} t-${S.t}${near ? ' near' : ''}${S.bare ? ' bare' : ''}${hr ? ' hr' : ''}`
    root.innerHTML = at.phase === 'normal' ? `<div class="scr">${screen(at, o)}<div class="tick"><span>${D.ticker.map(esc).join('<i>•</i>')}</span></div></div>` : `<div class="scr">${phase(at, o)}</div>`
  }
  root.querySelectorAll('[data-clock]').forEach(e => { e.textContent = D.hm(s) + (e.dataset.clock === 's' ? ':' + D.pad(s % 60) : '') })
  root.querySelectorAll('[data-count]').forEach(e => { const t = D.left(at.left); if (e.dataset.count === 's') e.innerHTML = t.slice(0, -3) + '<i>' + t.slice(-3) + '</i>'; else e.textContent = t })
  root.querySelectorAll('[data-passed]').forEach(e => { e.style.width = at.passed * 100 + '%' })
  root.querySelectorAll('[data-ends]').forEach(e => { e.textContent = D.left(at.ends) })
  // After the clocks are filled in: they decide how much room the name has.
  if (redrawn) root.querySelectorAll('.name').forEach(e => {
    const span = e.firstElementChild
    if (span.offsetWidth <= e.clientWidth) return
    e.classList.add('long')
    const far = span.offsetWidth - e.clientWidth, unit = Math.max(innerWidth, innerHeight) / 100
    span.style.setProperty('--d', -far + 'px')
    span.style.setProperty('--t', Math.max(20, far / unit) + 's') // a glide is a quarter of the cycle: 4u a second
  })
  // Against burn-in: the whole picture moves a little every minute, around a small square.
  const step = Math.floor(s / 60) % 4, d = [[-.35, -.35], [.35, -.35], [.35, .35], [-.35, .35]][step], scr = root.firstElementChild
  if (scr) scr.style.transform = `translate(${u(d[0])},${u(d[1])})`
}
const set = next => { if (next.s || 'n' in next) base = Date.now(); Object.assign(S, next); draw(true) }
addEventListener('message', e => { if (e.source === parent && e.data && e.data.mizwala) set(e.data.mizwala) })
addEventListener('resize', () => draw(true))
addEventListener('keydown', e => {
  const step = (list, v, d) => list[(list.findIndex(x => x[0] === v) + d + list.length) % list.length][0]
  const k = e.key
  if (k === 'ArrowRight' || k === 'ArrowLeft') set({ t: step(D.templates, S.t, k === 'ArrowRight' ? 1 : -1) })
  else if (k === 'ArrowUp' || k === 'ArrowDown') set({ p: step(D.palettes, S.p, k === 'ArrowDown' ? 1 : -1) })
  else if (k === 'Enter' || k === ' ') { const s = step(D.scenes, S.s, 1); set(s === D.scenes[0][0] ? { s, n: (S.n + 1) % 5 } : { s }) }
  else return
  e.preventDefault()
})
setInterval(() => draw(), 250)
setInterval(() => { slide++; const box = document.querySelector('.slide-box'); if (box && !S.bare) box.innerHTML = slideHtml() }, 8000)
draw(true)
if (q.has('slide')) { slide = Number(q.get('slide')) || 0; draw(true) }
if (!embedded) {
  const h = document.createElement('div'); h.className = 'hint'; h.textContent = 'Remote: ◀ ▶ template · ▲ ▼ warna · OK waktu'
  document.body.appendChild(h); setTimeout(() => h.remove(), 7000)
}
})()
