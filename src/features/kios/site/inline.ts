// The storefront's inline scripts, small enough not to be files. Their text is fixed, so the policy allows each by its
// hash (policy.ts): what differs per page comes from data attributes.

// Product search (SPEC 4): hides the product blocks whose title does not hold the words typed.
export const SEARCH = `const q=document.getElementById('k-search'),none=document.getElementById('k-none');q.addEventListener('input',()=>{const w=q.value.toLowerCase().trim().split(/\\s+/).filter(Boolean);let n=0;for(const e of document.querySelectorAll('[data-product]')){const ok=w.every(x=>e.dataset.product.includes(x));e.hidden=!ok;if(ok)n++}document.querySelectorAll('.k-grid').forEach(g=>{g.hidden=![...g.querySelectorAll('[data-product]')].some(c=>!c.hidden)});none.hidden=n>0})`

// The view and click beacon (SPEC 13). One view per page shown (a prerendered page counts once it is shown), and one
// click per link followed inside a block, also with the middle button. The editor's preview (a frame) counts nothing. It
// says what was viewed (`data-kind`, `data-target`) or clicked, nothing about the visitor.
export const BEACON = `(()=>{const d=document.currentScript.dataset;if(self!==top)return;const s=(kind,target)=>navigator.sendBeacon('/api/kios/hit',new Blob([JSON.stringify({kind,target})],{type:'application/json'}));const v=()=>s(d.kind,Number(d.target));document.prerendering?document.addEventListener('prerenderingchange',v,{once:true}):v();const k=e=>{if(e.type==='auxclick'&&e.button!==1)return;const a=e.target.closest('a'),b=a&&a.closest('[data-block]');if(b)s('block',Number(b.dataset.block))};addEventListener('click',k);addEventListener('auxclick',k)})()`

export const INLINE_SCRIPTS = [SEARCH, BEACON]
