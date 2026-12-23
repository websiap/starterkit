import { BAD_PHOTO, MAX_PHOTO, PROOF_LABEL, longDate, rupiah, type HouseView, type Item } from './contract'

// "Sudah transfer?" on the house's own page (SPEC 7): the form, and the proofs sent before.

/** Adds up the ticked dues, makes the photo smaller, and sends both. */
const SCRIPT = `(()=>{const f=document.getElementById('proof');if(!f)return;
const picks=()=>[...f.querySelectorAll('[data-left]:checked')],sum=()=>picks().reduce((a,x)=>a+Number(x.dataset.left),0),out=f.querySelector('output');
const show=()=>{out.textContent='Rp'+sum().toLocaleString('id-ID')};f.addEventListener('change',show);show();
const shrink=async file=>{let b;try{b=await createImageBitmap(file)}catch{throw new Error(${JSON.stringify(BAD_PHOTO)})}
const s=Math.min(1,1600/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=Math.round(b.width*s);c.height=Math.round(b.height*s);c.getContext('2d').drawImage(b,0,0,c.width,c.height);
const j=await new Promise(r=>c.toBlob(r,'image/jpeg',.82));const p=j&&j.size<file.size?j:file;if(p.size>${MAX_PHOTO})throw new Error(${JSON.stringify(BAD_PHOTO)});return p};
f.addEventListener('submit',async e=>{e.preventDefault();const b=f.querySelector('button[type=submit]'),m=f.querySelector('.error'),old=b.textContent;m.textContent='';
if(!picks().length){m.textContent='Pilih iuran yang dibayar.';return}
b.disabled=true;b.textContent='Mengirim…';
try{const d=new FormData();d.append('data',JSON.stringify({items:picks().map(x=>JSON.parse(x.value)),total:sum(),transferDate:f.date.value,note:f.note.value}));d.append('photo',await shrink(f.photo.files[0]),'bukti');
const r=await fetch(f.dataset.send,{method:'POST',body:d}),a=await r.json().catch(()=>({}));if(!r.ok)throw new Error(a.error||'Gagal. Coba lagi.');location.hash='bukti';location.reload()}
catch(x){m.textContent=x instanceof TypeError?'Tidak ada sambungan internet. Coba lagi.':x.message;b.disabled=false;b.textContent=old}})})()`

const Pick = ({ item, checked = false }: { item: Item; checked?: boolean }) => <label class="pick">
  <input type="checkbox" value={JSON.stringify({ typeId: item.typeId, month: item.month })} data-left={String(item.left)} checked={checked} /><span>{item.label}</span><b class="num">{rupiah(item.left)}</b></label>

export function ProofForm({ view: { dues, account, today }, token }: { view: HouseView; token: string }) {
  const ahead = [...dues.ahead.flatMap(type => type.items), ...dues.later]
  if (!dues.payable.length && !ahead.length) return null
  return <section class="card"><details open={dues.arrears > 0}><summary>Sudah transfer? Kirim buktinya</summary>
    <form id="proof" data-send={`/api/bukuwarga/w/${token}/proofs`}>
      {account ? <><p class="muted" style="margin:.5rem 0 .2rem">Transfer ke</p><p class="lines" style="margin:0;font-weight:600">{account}</p></> : <p class="muted">Tanyakan nomor rekening kepada bendahara.</p>}
      <p style="margin:.9rem 0 .3rem;font-weight:600;font-size:.92rem">Untuk iuran</p>
      {dues.payable.map(item => <Pick item={item} checked={dues.arrearsItems.some(row => row.typeId === item.typeId && row.month === item.month)} />)}
      {ahead.length > 0 && <details open={!dues.payable.length}><summary>Bayar di muka</summary>{ahead.map(item => <Pick item={item} />)}</details>}
      <div class="row" style="border-top:1px solid #d9e0db"><b>Jumlah transfer</b><output class="num" style="font-weight:700"></output></div>
      <label for="date">Tanggal transfer</label><input id="date" name="date" type="date" required max={today} value={today} />
      <label for="photo">Foto bukti</label><input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" required />
      <label for="note">Catatan (boleh kosong)</label><input id="note" name="note" maxlength={200} autocomplete="off" />
      <p class="error" role="alert"></p>
      <p style="margin:.9rem 0 0"><button type="submit">Kirim bukti</button></p>
    </form>
    <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
  </details></section>
}

export const ProofList = ({ view: { proofs }, token }: { view: HouseView; token: string }) => proofs.length === 0 ? null : <section class="card" id="bukti"><h2>Bukti yang dikirim</h2>
  {proofs.map(row => <div class="row"><span>{longDate(row.at)} <span class="tag">{PROOF_LABEL[row.status]}</span><br /><span class="muted">{row.lines.map(line => line.label).join(', ')}</span>
    {row.reason && <><br />Alasan: {row.reason}</>}<br /><a href={`/api/bukuwarga/w/${token}/proofs/${row.id}/photo`} target="_blank">Lihat foto</a>{row.receipt && <> · <a href={`/kuitansi/${row.receipt}`}>Kuitansi</a></>}</span><b>{rupiah(row.total)}</b></div>)}
</section>
