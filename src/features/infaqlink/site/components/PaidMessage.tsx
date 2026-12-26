/** @jsxImportSource react */
import type { Flow } from "@/features/infaqlink/payments";
import { rupiah } from "@/features/infaqlink/format";

/** What a payment that went through says. A voucher opens the material without money, so it thanks for none. */
export const PaidMessage = ({ flow, amount }: { flow: Flow | undefined; amount: number }) => (
  <>
    <h2 className="font-arabic text-2xl font-bold text-foreground">
      {flow === "voucher" ? "Kode voucher diterima" : "Jazakumullahu Khairan!"}
    </h2>
    {flow === "voucher" ? (
      <p className="text-sm text-muted-foreground">
        Anda bisa lanjut ke materinya tanpa membayar. Tidak ada uang infaq yang dibayarkan.
      </p>
    ) : (
      <p className="text-sm text-muted-foreground">
        Infaq Anda sebesar <span className="font-bold text-primary">{rupiah(amount)}</span> telah diterima.
      </p>
    )}
  </>
);
