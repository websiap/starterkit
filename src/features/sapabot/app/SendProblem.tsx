/** @jsxImportSource react */

/** Why a message did not reach the customer, in plain words, with the channel's own words folded away. */
export function SendProblem({ problem, uncertain, error }: { problem: string; uncertain: boolean; error: string | null }) {
  return (
    <div className={`text-xs break-words ${uncertain ? 'text-muted-foreground' : 'text-destructive'}`}>
      <p><strong>{uncertain ? 'Belum pasti terkirim.' : 'Gagal terkirim.'}</strong> {problem}</p>
      {error && (
        <details className="mt-0.5 text-muted-foreground">
          <summary className="cursor-pointer">Teks asli</summary>
          <p className="mt-0.5 font-mono text-[11px] break-all">{error}</p>
        </details>
      )}
    </div>
  )
}
