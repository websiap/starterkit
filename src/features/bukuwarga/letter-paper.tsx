import { longDate, type Letter } from './contract'
import { Paper } from './paper'

/** An approved cover letter on one A4 page. `signature` is the address of its image, or null. */
export function LetterPaper({ letter: r, signature }: { letter: Letter; signature: string | null }) {
  const [first, ...rest] = r.letterhead.split('\n')
  return <Paper size="A4">
    <header style="text-align:center;border-bottom:3px double #1c1917;padding-bottom:.75rem"><h1 style="font-size:1.35rem">{first}</h1>{rest.map(line => <div>{line}</div>)}</header>
    <div style="text-align:center;margin:1.5rem 0"><h2 style="margin:0;font-size:1.15rem;text-decoration:underline">SURAT PENGANTAR</h2><div>Nomor: {r.number}</div></div>
    <p>Yang bertanda tangan di bawah ini, Ketua {r.community.name}, menerangkan bahwa:</p>
    <dl style="margin-left:1.5rem">
      <dt>Nama</dt><dd><b>{r.residentName}</b></dd>
      <dt>NIK</dt><dd style="border-bottom:1px dotted #57534e;max-width:18rem">&nbsp;</dd>
      <dt>Alamat</dt><dd>Rumah {r.houseNumber}{r.rt && `, RT ${r.rt}`}{r.community.address && <span class="lines">{`\n${r.community.address}`}</span>}</dd>
      <dt>Keperluan</dt><dd>{r.purpose}</dd>
      {r.details && <><dt>Keterangan</dt><dd class="lines">{r.details}</dd></>}
    </dl>
    <p>Orang tersebut benar warga di lingkungan kami. Surat pengantar ini diberikan untuk keperluan di atas dan agar dipakai sebagaimana mestinya.</p>
    <div class="keep" style="margin:2rem 0 0 auto;width:16rem;text-align:center">
      <div>{longDate(r.date)}</div><div>Ketua {r.community.name}</div>
      {signature ? <img src={signature} alt="Tanda tangan" style="display:block;height:5.5rem;max-width:100%;object-fit:contain;margin:.25rem auto" /> : <div style="height:5.5rem" />}
      <b>{r.signedName || '(…………………………)'}</b>
    </div>
  </Paper>
}
