/** @jsxImportSource react */
import { QrCode, Wallet, Ticket, Loader2 } from "lucide-react";
import { useMediaQuery } from "@/features/infaqlink/site/hooks/useMediaQuery";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/ui/components/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from "@/features/infaqlink/site/components/ui/drawer";

interface PaymentMethodDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectQris: () => void;
  onSelectPop: () => void;
  onSelectVoucher: () => void;
  loadingMethod: "qris" | "pop" | "voucher" | null;
}

export const PaymentMethodDialog = ({
  open,
  onOpenChange,
  onSelectQris,
  onSelectPop,
  onSelectVoucher,
  loadingMethod,
}: PaymentMethodDialogProps) => {
  const isLoading = loadingMethod !== null;
  const isDesktop = useMediaQuery("(min-width: 640px)");

  const content = (
    <>
      {/* QRIS — compact primary option */}
      <button
        type="button"
        onClick={onSelectQris}
        disabled={isLoading}
        className="flex w-full items-center gap-3 rounded-lg border border-border bg-secondary p-3.5 text-left transition-colors hover:border-primary/40 hover:bg-secondary disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-card text-primary"
          aria-hidden="true"
        >
          {loadingMethod === "qris" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <QrCode className="h-4 w-4" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-foreground">QRIS</span>
          <span className="block text-xs leading-relaxed text-muted-foreground">
            Scan dari semua aplikasi QRIS
          </span>
        </span>
      </button>

      <div className="my-4 h-px bg-border" />

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onSelectPop}
          disabled={isLoading}
          className="flex items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {loadingMethod === "pop" ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Memuat…
            </>
          ) : (
            <>
              <Wallet className="h-3.5 w-3.5" />
              Lainnya
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onSelectVoucher}
          disabled={isLoading}
          className="flex items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {loadingMethod === "voucher" ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Proses…
            </>
          ) : (
            <>
              <Ticket className="h-3.5 w-3.5" />
              Voucher
            </>
          )}
        </button>
      </div>
    </>
  );

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={isLoading ? undefined : onOpenChange}>
        <DialogContent className="max-w-[360px] rounded-xl p-6 sm:max-w-[360px]" showCloseButton={!isLoading}>
          <DialogHeader className="gap-0 space-y-1.5 text-left">
            <DialogTitle className="text-xl leading-tight">
              Pilih metode pembayaran
            </DialogTitle>
            <DialogDescription className="text-sm">
              QRIS direkomendasikan untuk pembayaran cepat.
            </DialogDescription>
          </DialogHeader>
          <div className="pt-3">{content}</div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Drawer open={open && !isLoading} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader className="text-left">
          <DrawerTitle className="sr-only">Pilih metode pembayaran</DrawerTitle>
          <DrawerDescription className="sr-only">
            QRIS direkomendasikan untuk pembayaran cepat.
          </DrawerDescription>
          <h2 className="text-xl font-bold leading-tight text-foreground">
            Pilih metode pembayaran
          </h2>
          <p className="text-sm text-muted-foreground">
            QRIS direkomendasikan untuk pembayaran cepat.
          </p>
        </DrawerHeader>
        <div className="px-4 pb-6">{content}</div>
      </DrawerContent>
    </Drawer>
  );
};
