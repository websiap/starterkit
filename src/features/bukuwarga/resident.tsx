import type { Child } from 'hono/jsx'
import type { Community } from './contract'

// The frame of the pages residents open from the link (SPEC 9): server-rendered, made for a phone.

const STYLE = `
:root{color-scheme:light;background:#f1f5f2}body{margin:0;background:#f1f5f2;color:#1c1917;font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
.w{max-width:40rem;margin:0 auto;padding:1rem 1rem 3rem;overflow-wrap:anywhere}
.w header{padding:1.25rem 0 1rem}.w h1{font-size:1.5rem;line-height:1.2;margin:0}.w h2{font-size:1.05rem;margin:0 0 .75rem}.w h3{font-size:.95rem;margin:1rem 0 .4rem}
.w a:not(.btn){color:#1d5a3f;text-decoration:underline}
.muted{color:#57534e;font-size:.9rem}.lines{white-space:pre-line}
.card{background:#fff;border:1px solid #d9e0db;border-radius:.75rem;padding:1rem;margin:0 0 1rem}
.big{font-size:1.75rem;font-weight:700;font-variant-numeric:tabular-nums}
.row{display:flex;justify-content:space-between;gap:1rem;padding:.4rem 0;border-top:1px solid #edf0ee}.row:first-of-type{border-top:0}.row b,.num{font-variant-numeric:tabular-nums;white-space:nowrap}
.w button,.btn{display:inline-block;box-sizing:border-box;font:inherit;font-weight:600;min-height:2.75rem;padding:.55rem 1.1rem;border:0;border-radius:.55rem;background:#25684a;color:#fff;cursor:pointer;text-decoration:none}
.w button:disabled{opacity:.6}.w button.plain{background:#fff;color:#1c1917;border:1px solid #c9d2cc}
.w label{display:block;font-weight:600;font-size:.92rem;margin:.9rem 0 .3rem}
.w input:not([type=checkbox]),.w textarea,.w select{box-sizing:border-box;width:100%;font:inherit;padding:.6rem .75rem;border:1px solid #b9c4bd;border-radius:.55rem;background:#fff;color:inherit}
.w :focus-visible{outline:3px solid #7fb79b;outline-offset:1px}
.code{text-transform:uppercase;letter-spacing:.3em;font-size:1.25rem!important;font-weight:600}
.error{color:#991b1b;margin:.6rem 0 0;font-weight:600}.error:empty{display:none}
.months{display:grid;grid-template-columns:repeat(auto-fill,minmax(6.2rem,1fr));gap:.4rem;list-style:none;margin:0;padding:0}
.months li{border:1px solid #d9e0db;border-radius:.5rem;padding:.35rem;text-align:center;font-size:.82rem}.months b{display:block}
.months .wide{grid-column:1/-1}
.lunas{background:#dff1e7;border-color:#9ccdb3!important;color:#14532d}.sebagian{background:#fdf0d5;border-color:#ecc979!important;color:#7a4a05}.bebas{background:#f3f4f3;color:#57534e}
.tag{display:inline-block;border-radius:1rem;padding:.05rem .6rem;font-size:.8rem;font-weight:600;background:#eceeed}
.pick{display:flex!important;align-items:center;gap:.7rem;font-weight:400!important;margin:0!important;padding:.55rem 0;border-top:1px solid #edf0ee}.pick:first-of-type{border-top:0}.pick input{width:1.25rem;height:1.25rem}.pick span{flex:1}
details summary{cursor:pointer;font-weight:600;padding:.25rem 0}`

/** Forms with `data-api` are sent as JSON; the answer's error shows in the form, and success opens `data-next` or reloads. */
const SCRIPT = `
document.addEventListener('submit',async e=>{const f=e.target;if(!f.dataset.api)return;e.preventDefault();
const b=f.querySelector('button[type=submit]'),m=f.querySelector('.error');b.disabled=true;if(m)m.textContent='';
try{const r=await fetch(f.dataset.api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(f)))});
const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Gagal. Coba lagi.');if(f.dataset.next)location.href=f.dataset.next;else location.reload()}
catch(x){if(m)m.textContent=x instanceof TypeError?'Tidak ada sambungan internet. Coba lagi.':x.message;b.disabled=false}});`

/** Text with the *bold* of WhatsApp. */
export const Rich = ({ text }: { text: string }) => <p class="lines" style="margin:0">{text.split(/\*([^*\n]+)\*/).map((part, i) => i % 2 ? <b>{part}</b> : part)}</p>

export const Resident = ({ community, title, children }: { community: Community; title?: string; children: Child }) => <>
  <style dangerouslySetInnerHTML={{ __html: STYLE }} />
  <main class="w">
    <header><h1>{title ?? community.name}</h1><p class="muted lines" style="margin:.35rem 0 0">{title ? community.name : community.address}</p></header>
    {children}
  </main>
  <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
</>
