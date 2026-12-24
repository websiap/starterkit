// The TV's own look (the starter's stylesheet is left out on /tv), after docs/mizwala/prototypes. One unit `--u` is 1%
// of the screen's longer side, so TVs of any resolution get the same proportions; `--s` is the admin's text scale, for
// slides and running text only. Classes on `.tv-root`: `t-` template, `p-` palette, `n0`–`n4` the prayer whose colour
// shows, `near` (15 minutes before a prayer), `bare` (no slide), `hr` (an hour or more to go), `m0` (no Imsak or
// Terbit). `ls` and `pt` on a screen: landscape, portrait. System fonts only: nothing to download, so nothing to miss
// offline. No blur, color-mix(), inset, or other recent CSS: kiosk browsers on TV boxes can be years old.
import { PALETTE_CSS } from './palettes'

const u = (n: number) => `calc(var(--u)*${n})`
const s = (n: number) => `calc(var(--u)*var(--s)*${n})`

export const TV_CSS = `
*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;background:#000;cursor:none}
.tv-root{--u:1vmax;--s:1;position:fixed;top:0;right:0;bottom:0;left:0;background:var(--bg);color:var(--fg);font-family:Roboto,system-ui,-apple-system,'Segoe UI',sans-serif;font-variant-numeric:tabular-nums;line-height:1.1}
${PALETTE_CSS}
.scr{position:absolute;top:${u(-.35)};right:${u(-.35)};bottom:${u(-.35)};left:${u(-.35)};display:flex;flex-direction:column}
.body{flex:1;min-height:0;position:relative}
/* The mosque's name keeps one size and one line. A longer one rests, glides to its end, rests, and glides back. */
.name{flex:none;max-width:100%;font-weight:700;white-space:nowrap;overflow:hidden;line-height:1.2}.name span{display:inline-block}
.name.long{text-align:left;-webkit-mask-image:linear-gradient(90deg,#000 94%,transparent);mask-image:linear-gradient(90deg,#000 94%,transparent)}.name.long span{padding-right:${u(2.5)};animation:glide var(--t) ease-in-out infinite}
@keyframes glide{0%,22%{transform:none}47%,72%{transform:translateX(var(--d))}97%,to{transform:none}}
.soft{color:var(--soft)}.clock,.count{font-weight:700;line-height:1;letter-spacing:-.02em;white-space:nowrap}
.event{display:inline-block;color:var(--mark,var(--ink));font-weight:600}
.tick{flex:none;height:${u(4.6)};background:var(--tile);color:var(--fg);font-size:${s(2.3)};display:flex;align-items:center;overflow:hidden;white-space:nowrap}
.belt{flex:1;min-width:0;overflow:hidden}.belt>span{display:inline-block;max-width:100%;padding:0 ${u(3)};overflow:hidden;text-overflow:ellipsis;vertical-align:middle}
.belt>.run{max-width:none;padding:0 0 0 100%;overflow:visible;animation:run var(--dur) linear infinite}.belt b{color:var(--ink);font-weight:700;margin-right:.4em}.belt i{color:var(--mark,var(--ink));font-style:normal;margin:0 1.2em}
.state{flex:none;font-size:${u(1.4)};color:var(--soft);padding:0 ${u(3)} 0 ${u(1.4)}}
.tick.syuruq{justify-content:center;background:var(--accent);color:var(--on);font-weight:600}
@keyframes run{to{transform:translateX(-100%)}}
.pr{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${u(.7)};white-space:nowrap}
.pr em{font-style:normal;font-size:${u(2.2)};font-weight:500;color:var(--soft)}.pr b{font-size:${u(4.4)};line-height:1;letter-spacing:-.03em}.pr small{font-size:${u(1.75)};color:var(--soft)}
.pr.on{background:var(--accent);color:var(--on)}.pr.on em,.pr.on small{color:var(--on)}
.pr.minor b{font-size:${u(2.9)}}.pr.minor div{display:flex;flex-direction:column;align-items:center;gap:${u(.2)}}.pr.minor em{font-size:${u(1.6)}}
/* slides: sizes in em, so each template sets one font size */
.slide{position:relative;overflow:hidden;height:100%;font-size:${s(2.6)}}
.slide .in{position:absolute;top:0;right:0;bottom:0;left:0;padding:1.2em 1.4em}
/* "room" is the space a slide has; its content ("fit") shrinks until it fits (tv/slides.tsx) */
.room{height:100%;display:flex;overflow:hidden}.fit{width:100%;margin:auto 0}
.slide h2{font-size:1.5em;margin:0 0 .5em;color:var(--ink);line-height:1.1}.slide p{margin:0;font-size:1.15em;line-height:1.35;white-space:pre-line}.slide .sub{color:var(--soft);margin-bottom:.4em}.slide .rows+.sub{margin:.6em 0 0}
.slide .row{display:flex;justify-content:space-between;align-items:baseline;gap:1em;padding:.42em 0;border-top:1px solid var(--line)}.slide .row span{min-width:0;overflow-wrap:anywhere}.slide .row b{min-width:0;text-align:right;overflow-wrap:anywhere}.slide .row:not(.nw)>span{flex:none;max-width:45%}.slide .row.nw b{flex:none;white-space:nowrap}
.fit.cols .rows{display:grid;grid-template-columns:1fr 1fr;column-gap:2em}
.slide .row small{display:block;font-size:.75em;color:var(--soft)}.slide .row .in-money{color:var(--ink)}.slide .row.total{font-size:1.25em}.slide .row.total b{color:var(--ink)}
.slide .q{font-size:1.3em;line-height:1.3;font-weight:600;margin:0 0 .6em}
.slide .poster{display:flex;align-items:center;gap:1.2em}.slide .poster>img{flex:none;max-height:11em;max-width:9em;object-fit:contain}.slide .poster>div{min-width:0}
.slide .media{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:contain;border:0}
.slide svg{position:absolute;top:0;left:0;width:100%;height:100%}

/* A full-screen slide: only the clock, the countdown, and the running text stay. */
.whole{flex:1;min-height:0;position:relative}.whole .in{padding-top:${u(11)};padding-left:${u(4)};padding-right:${u(4)}}
.over{position:absolute;top:${u(2.2)};left:${u(3)};right:${u(3)};display:flex;justify-content:space-between}.over>div{background:var(--tile);border-radius:${u(1.4)};padding:${u(1.1)} ${u(1.8)}}
.over .clock{font-size:${u(5)}}.over .togo{display:flex;align-items:center;gap:${u(1.4)}}.over .togo em{font-style:normal;font-weight:600;font-size:${u(2)}}.over .togo .count{font-size:${u(4.4)};color:var(--ink)}

/* Mozaik */
.t-mozaik .body{display:grid;gap:${u(1.1)};padding:${u(2.2)} ${u(3)} ${u(1.2)};grid-template-columns:43fr 50fr;grid-template-rows:19.4fr 14.8fr 12.2fr}
.tile{background:var(--tile);border-radius:${u(1.6)};overflow:hidden;min-width:0;min-height:0}
.t-mozaik .a{padding:0 ${u(2.4)};display:flex;flex-direction:column;justify-content:center;gap:${u(.7)}}.t-mozaik .a .name{font-size:${u(2.2)}}.t-mozaik .a .clock{font-size:${u(7.4)}}.t-mozaik .a .soft,.t-mozaik .a .event{font-size:${u(1.7)}}
.t-mozaik .b{background:var(--accent);color:var(--on);padding:0 ${u(2.4)};display:flex;flex-direction:column;justify-content:center;gap:${u(1.1)}}.t-mozaik .b em{font-style:normal;font-size:${u(3)};font-weight:600}.t-mozaik .b .count{font-size:${u(8.6)}}
.t-mozaik .c{grid-column:2;grid-row:1/3}.t-mozaik .c .slide{font-size:${s(2.35)}}
.t-mozaik .d{grid-column:1/-1;display:grid;grid-template-columns:repeat(6,1fr);gap:${u(1.1)}}
.t-mozaik.near .ls.body,.t-mozaik.bare .ls.body{grid-template-columns:36fr 57fr}.t-mozaik.near .ls .a,.t-mozaik.bare .ls .a{grid-row:1/3}.t-mozaik.near .ls .b,.t-mozaik.bare .ls .b{grid-column:2;grid-row:1/3}
.t-mozaik.near .ls .b .count,.t-mozaik.bare .ls .b .count{font-size:${u(16)}}.t-mozaik.bare.hr .ls .b .count{font-size:${u(12)}}.t-mozaik.near .ls .b em,.t-mozaik.bare .ls .b em{font-size:${u(4.4)}}.t-mozaik.near .ls .a .clock,.t-mozaik.bare .ls .a .clock{font-size:${u(9.5)}}
.t-mozaik .pt.body{grid-template-columns:1fr;grid-template-rows:19.2fr 14.6fr 30.8fr 23.6fr;padding:${u(3)} ${u(2.8)} ${u(1.4)}}.t-mozaik .pt .c{grid-column:1;grid-row:3}.t-mozaik .pt .d{grid-template-columns:repeat(3,1fr)}
.t-mozaik .pt .a .clock{font-size:${u(8.2)}}.t-mozaik .pt .b .count{font-size:${u(9.8)}}.t-mozaik .c .in{padding:.9em 1.2em}.t-mozaik .pt .c .slide{font-size:${s(2.2)}}
.t-mozaik.near .pt.body,.t-mozaik.bare .pt.body{grid-template-rows:20fr 40fr 25fr}.t-mozaik.near .pt .b .count,.t-mozaik.bare .pt .b .count{font-size:${u(13.5)}}.t-mozaik.bare.hr .pt .b .count{font-size:${u(10.4)}}.t-mozaik.near .pt .b em,.t-mozaik.bare .pt .b em{font-size:${u(4.6)}}

/* without Imsak and Terbit: five tiles instead of six */
.t-mozaik.m0 .ls .d{grid-template-columns:repeat(5,1fr)}.t-mozaik.m0 .pt .d,.t-panggung.m0 .pt .bot{grid-template-columns:repeat(6,1fr)}.m0 .pt .d .pr,.m0 .pt .bot .pr{grid-column:span 2}.m0 .pt .d .k3,.m0 .pt .d .k4,.m0 .pt .bot .k3,.m0 .pt .bot .k4{grid-column:span 3}

/* Panggung */
.t-panggung .bg{position:absolute;top:0;right:0;bottom:0;left:0;overflow:hidden}.t-panggung .bg .slide{height:100%}.t-panggung .bg .dim{position:absolute;width:100%;height:100%;object-fit:cover;opacity:.3}
.t-panggung .stage{position:absolute;left:${u(3)};right:${u(3)};top:${u(14.2)};bottom:${u(15)}}.t-panggung .stage .in{padding:.4em .9em}.t-panggung .stage .slide{font-size:${s(2.7)}}
.t-panggung .top,.t-panggung .bot{position:absolute;left:${u(3)};right:${u(3)};background:var(--tile);border-radius:${u(1.6)};overflow:hidden}
.t-panggung .top{top:${u(2.2)};display:flex;align-items:center;justify-content:space-between;gap:${u(2)};padding:${u(1.3)} ${u(2)}}
.t-panggung .top>div:first-child{flex:1;min-width:0}.t-panggung .top .name{font-size:${u(2.7)}}.t-panggung .top .soft{font-size:${u(1.8)};margin-top:${u(.5)}}.t-panggung .top .mid{flex:none;text-align:right;font-size:${u(1.9)};line-height:1.45;margin-left:auto;white-space:nowrap}.t-panggung .top .clock{font-size:${u(6.6)}}
.t-panggung .bot{bottom:${u(1.2)};display:grid;grid-template-columns:23.5fr repeat(5,14.1fr);height:${u(12.6)}}
.t-panggung .cd{display:flex;flex-direction:column;justify-content:center;gap:${u(.9)};padding:0 ${u(1.5)};background:var(--accent);color:var(--on)}.t-panggung .cd em{font-style:normal;font-weight:600;font-size:${u(2.1)};white-space:nowrap}.t-panggung .cd .count{font-size:${u(6)}}.t-panggung.hr .ls .cd .count{font-size:${u(4.5)}}
.t-panggung .pr{border-left:1px solid var(--line)}.t-panggung .pr.on{background:none;color:var(--ink)}.t-panggung .pr.on em,.t-panggung .pr.on small{color:var(--ink)}
.t-panggung .big{position:absolute;left:${u(3)};right:${u(3)};top:${u(14)};bottom:${u(15)};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${u(1.4)};background:var(--accent);color:var(--on);border-radius:${u(1.6)}}.t-panggung .big em{font-style:normal;font-size:${u(3.8)};font-weight:600}.t-panggung .big .count{font-size:${u(15)}}
.t-panggung.near .ls .bot{grid-template-columns:repeat(5,1fr)}
.t-panggung .pt .top{flex-wrap:wrap;gap:${u(1)} ${u(2)}}.t-panggung .pt .top>div:first-child{flex:1 0 100%}.t-panggung .pt .top .mid{font-size:${u(1.55)}}.t-panggung .pt .top .clock{font-size:${u(6.3)};order:-1}.t-panggung .pt .top>div:first-child{order:-2}
.t-panggung .pt .bot{grid-template-columns:repeat(3,1fr);grid-template-rows:${u(12)} ${u(11)} ${u(11)};height:auto}.t-panggung .pt .cd{grid-column:1/-1;align-items:center}.t-panggung .pt .cd .count{font-size:${u(7.4)}}.t-panggung .pt .pr{border-top:1px solid var(--line)}
.t-panggung .pt .stage{top:${u(21)};bottom:${u(36.6)}}.t-panggung .pt .stage .slide{font-size:${s(2.2)}}
.t-panggung .pt .big{top:${u(21)};bottom:${u(26)}}.t-panggung .pt .big .count{font-size:${u(14)}}.t-panggung.near .pt .bot{grid-template-rows:${u(11)} ${u(11)}}

/* Fokus: everything in tiles, no slides. Sizes leave room for system fonts wider than Roboto (San Francisco, DejaVu). */
.t-fokus .body{display:flex;flex-direction:column;padding:${u(2.6)} ${u(3.4)} ${u(1.1)}}
.t-fokus .hd{display:flex;justify-content:space-between;align-items:flex-start;gap:${u(4)};font-size:${u(2.1)};line-height:1.35}.t-fokus .hd>div:first-child{flex:1;min-width:0}.t-fokus .hd .name{font-size:${u(2.7)}}.t-fokus .hd>div:last-child{text-align:right;white-space:nowrap}
.t-fokus .main{flex:1;min-height:0;display:flex;align-items:center;justify-content:space-between;gap:${u(3)}}.t-fokus .main .clock{font-size:${u(18.5)};letter-spacing:-.04em;margin-left:${u(-.8)}}
.t-fokus .nx{flex:none;width:${u(36)};background:var(--tile);border-radius:${u(1.6)};padding:${u(2)} ${u(2.4)} ${u(2.4)}}.t-fokus .nx em{display:block;font-style:normal;font-size:${u(2.8)};font-weight:600;margin-bottom:${u(1)}}.t-fokus .nx .count{font-size:${u(10)}}.t-fokus.hr .ls .nx .count{font-size:${u(7.3)}}
.t-fokus .count i{font-style:normal;color:var(--soft)}.t-fokus.near .count i{color:inherit}
.t-fokus .prog{height:${u(.6)};border-radius:${u(.3)};background:var(--line);overflow:hidden;margin-top:${u(1.7)}}.t-fokus .prog div{height:100%;border-radius:${u(.3)};background:var(--mark,var(--ink))}
.t-fokus.near .main{flex-direction:row-reverse}.t-fokus.near .ls .nx{width:${u(56)};padding:${u(1.3)} ${u(2.4)} ${u(1.7)}}.t-fokus.near .nx .count{font-size:${u(17)};letter-spacing:-.04em}.t-fokus.near .nx em{font-size:${u(3.6)};margin-bottom:${u(.6)}}.t-fokus.near .ls .prog{margin-top:${u(1)}}.t-fokus.near .main .clock{font-size:${u(11)};margin:0}
/* "six": with Terbit, narrower than the prayers; without it they are larger */
.t-fokus .ps{display:grid;grid-template-columns:repeat(5,1fr);gap:${u(.8)}}.t-fokus .ls .ps.six{grid-template-columns:1fr .78fr repeat(4,1fr)}
.t-fokus .pr{height:${u(12.4)};align-items:flex-start;padding:0 ${u(1.2)};border-radius:${u(1.4)}}.t-fokus .pr b{font-size:${u(5.2)}}.t-fokus .six .pr b{font-size:${u(4.4)}}.t-fokus .pr small:empty::after{content:'\\00a0'}
.t-fokus .pr.sun b{color:var(--soft)}.t-fokus .ls .pr.sun b{font-size:${u(3.2)};line-height:${u(4.4)}}
.t-fokus .tick{margin:0 ${u(3.4)} ${u(2)};border-radius:${u(1.4)};height:${u(5)}}.t-fokus .tick:not(.syuruq)::before{content:'Info';flex:none;align-self:stretch;display:flex;align-items:center;padding:0 ${u(1.6)};font-size:${u(2.3)};font-weight:700;background:var(--mark,var(--accent));color:var(--mon,var(--on))}
.t-fokus .pt.body{padding-left:${u(3)};padding-right:${u(3)}}.t-fokus .pt.body+.tick{margin-left:${u(3)};margin-right:${u(3)}}.t-fokus .pt .hd{flex-direction:column;align-items:center;text-align:center;gap:${u(.6)}}.t-fokus .pt .hd>div:first-child{flex:none;max-width:100%}.t-fokus .pt .hd>div:last-child{text-align:center}
.t-fokus .pt .main{flex-direction:column;justify-content:space-evenly;gap:0}.t-fokus .pt .main .clock{font-size:${u(15.4)};margin:0}.t-fokus .pt .nx{width:100%}.t-fokus.near .pt .main{flex-direction:column-reverse}.t-fokus.near .pt .nx .count{font-size:${u(15.4)}}.t-fokus.near .pt .main .clock{font-size:${u(10)}}
.t-fokus .pt .ps{grid-template-columns:1fr;gap:${u(.6)}}.t-fokus .pt .pr{height:${u(5.9)};display:grid;grid-template-columns:1fr auto ${u(13)};align-items:center;padding:0 ${u(2)}}.t-fokus .pt .pr em{font-size:${u(3)}}.t-fokus .pt .pr b{font-size:${u(4.6)}}.t-fokus .pt .pr small{text-align:right}

/* Klasik */
.t-klasik .body{display:grid;grid-template-columns:${u(37)} 1fr}
.t-klasik .side{background:var(--tile);padding:${u(2)} ${u(2)} ${u(1)} ${u(3)};display:flex;flex-direction:column;min-height:0}
.t-klasik .side .clock{font-size:${u(9)}}.t-klasik .side .soft{font-size:${u(1.8)};line-height:1.4;margin:${u(.8)} 0}
.list{flex:1;display:flex;flex-direction:column;justify-content:space-between;margin:0 ${u(-1)}}.list .pr{flex:1;display:grid;grid-template-columns:1fr auto ${u(7.4)};padding:0 ${u(1)};border-radius:${u(.9)};align-items:center}.list .pr em{font-size:${u(2.7)}}.list .pr b{font-size:${u(4)}}.list .pr small{text-align:right;font-size:${u(1.6)}}.list .pr.min b{font-size:${u(2.7)};color:var(--soft)}.list .pr.min em{font-size:${u(2)}}
.t-klasik .right{display:flex;flex-direction:column;min-width:0;min-height:0}.t-klasik .hd{display:flex;align-items:center;justify-content:space-between;gap:${u(2)};padding:${u(2)} ${u(3)} ${u(1.3)} ${u(2.4)}}.t-klasik .hd>div:first-child{flex:1;min-width:0}.t-klasik.near .hd>div:first-child{flex:none;max-width:100%}.t-klasik .hd .name{font-size:${u(2.5)}}.t-klasik .hd .event{font-size:${u(1.8)};margin-top:${u(.6)}}
.t-klasik .nx{flex:none;text-align:right}.t-klasik .nx em{display:block;font-style:normal;font-size:${u(2)};font-weight:600;margin-bottom:${u(.5)}}.t-klasik .nx .count{font-size:${u(6)};color:var(--ink)}
.t-klasik.hr .pt .nx .count{font-size:${u(5)}}
.t-klasik .stage{flex:1;min-height:0}.t-klasik.near .ls .hd{flex:1;flex-direction:column;justify-content:center;align-items:center;text-align:center}.t-klasik.near .ls .nx{text-align:center}.t-klasik.near .ls .nx em{font-size:${u(4)}}.t-klasik.near .ls .nx .count{font-size:${u(17)}}
.t-klasik .pt.body{grid-template-columns:1fr;grid-template-rows:auto 1fr}.t-klasik .pt .side{padding:${u(2.8)} ${u(3.4)} ${u(1)};height:${u(56)}}.t-klasik .pt .side .clock{font-size:${u(12)};text-align:center}.t-klasik .pt .side .soft{text-align:center;font-size:${u(2)}}.t-klasik .pt .list .pr b{font-size:${u(4.4)}}.t-klasik .pt .list .pr.min b{font-size:${u(3)}}.t-klasik .pt .list .pr small{font-size:${u(1.8)}}.t-klasik .pt .list .pr{grid-template-columns:1fr auto ${u(11)}}
.t-klasik .pt .slide{font-size:${s(2.1)}}.t-klasik.near .pt .hd{flex:1;flex-direction:column;justify-content:center}.t-klasik.near .pt .nx{text-align:center}.t-klasik.near .pt .nx em{font-size:${u(3.6)}}.t-klasik.near .pt .nx .count{font-size:${u(14)}}

/* The logo and the name, side by side. */
.brand{display:flex;align-items:center;gap:${u(1.1)};min-width:0;max-width:100%}.brand .name{flex:0 1 auto;min-width:0}.brand img{flex:none;height:${u(3.2)};max-width:${u(8)};object-fit:contain}.t-panggung .brand img{height:${u(5)}}.t-panggung .brand>div:last-child{min-width:0}
/* a long address must not push the panel over the slide: one line, or two in portrait */
.t-panggung .ls .brand .soft{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.t-panggung .pt .brand .soft{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.t-fokus .pt .brand,.t-klasik.near .brand{justify-content:center}

/* full-screen phases, shared by every template */
.ph{position:absolute;top:0;right:0;bottom:0;left:0;background:var(--bg);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:${u(1.8)};padding:0 ${u(5)}}
.ph em{font-style:normal;font-size:${u(3.2)};font-weight:600;color:var(--ink)}.ph h1{margin:0;font-size:${u(7)}}.ph .count{font-size:${u(20)};color:var(--ink)}.ph .im{font-size:${u(3.8)};font-weight:600}.ph p{margin:0;font-size:${u(3)};color:var(--soft)}.ph .clock{font-size:${u(4)};color:var(--soft)}.ph .im,.ph p{max-width:100%;overflow-wrap:anywhere}
.ph.adzan{background:var(--accent);color:var(--on)}.ph.adzan em,.ph.adzan p,.ph.adzan .clock{color:var(--on)}.ph.adzan h1{font-size:${u(14)}}
.ph.pt .count{font-size:${u(16)}}.ph.pt.adzan h1{font-size:${u(10)}}
.ph.dark{background:#000}.ph.dark h1{color:#5a5a5a;font-size:${u(4.4)}}.ph.dark p{color:#555;font-size:${u(2.6)}}.ph.dark .clock{color:#444;font-size:${u(4)}}

.sleep{position:fixed;top:0;right:0;bottom:0;left:0;background:#000}.sleep .clock{position:absolute;transform:translate(-50%,-50%);font-size:${u(2.6)};font-weight:400;color:#2e2e2e}
.test,.sound{position:fixed;left:50%;transform:translateX(-50%);background:#B3261E;color:#fff}.test{top:${u(1)};font-size:${u(1.4)};padding:${u(.4)} ${u(1.2)};border-radius:99em}
.sound{bottom:${u(5)};max-width:80vw;text-align:center;font-size:${u(1.3)};padding:${u(.5)} ${u(1.2)};border-radius:${u(.6)}}
.warn{position:fixed;top:0;right:0;bottom:0;left:0;--u:1vmax;background:#2A1210;color:#F3EDE0;font-family:Roboto,system-ui,-apple-system,'Segoe UI',sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3vh;text-align:center;padding:0 8vw}
.warn h1{font-size:${u(4.6)};margin:0}.warn p{font-size:${u(2.2)};line-height:1.35;margin:0;color:#F1D6CF;max-width:70vw}
.pair{position:absolute;top:0;right:0;bottom:0;left:0;display:flex;flex-wrap:wrap;align-items:center;align-content:center;justify-content:center;gap:${u(4)} ${u(6)};padding:0 8vw}
.pair h1{font-size:${u(3.6)};margin:0 0 ${u(1.2)}}.pair p{font-size:${u(2)};line-height:1.4;margin:0 0 ${u(.9)};color:var(--soft);max-width:${u(46)}}
.code{letter-spacing:.12em;color:var(--ink);font-weight:700;white-space:nowrap}.pair .code{font-size:${u(7)};margin:${u(1.8)} 0}.pair svg{width:${u(26)};height:${u(26)};border-radius:${u(1)}}
.pair-badge{position:fixed;right:${u(2)};top:${u(2)};display:flex;gap:${u(1.5)};align-items:center;background:var(--tile);border:2px solid var(--accent);border-radius:${u(1)};padding:${u(1.2)} ${u(1.6)};max-width:${u(40)}}
.pair-badge svg{width:${u(9)};height:${u(9)};flex:none}.pair-badge p{margin:0 0 ${u(.6)};font-size:${u(1.4)};line-height:1.3;color:var(--soft)}.pair-badge .code{font-size:${u(3)}}
`
