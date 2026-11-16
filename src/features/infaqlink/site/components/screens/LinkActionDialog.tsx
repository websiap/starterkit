/** @jsxImportSource react */
import { useState } from "react";
import { ArrowRight, Check, Copy, Loader2 } from "lucide-react";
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

interface LinkActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  linkId: string;
  linkTitle: string;
  onNavigate: (linkId: string) => void;
}

export const LinkActionDialog = ({
  open,
  onOpenChange,
  linkId,
  linkTitle,
  onNavigate,
}: LinkActionDialogProps) => {
  const isDesktop = useMediaQuery("(min-width: 640px)");
  const [copied, setCopied] = useState(false);
  const [navigating, setNavigating] = useState(false);

  const shortUrl = `${typeof window !== "undefined" ? window.location.origin : ""}/l/${linkId}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shortUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for older browsers
      const textarea = document.createElement("textarea");
      textarea.value = shortUrl;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleNavigate = () => {
    setNavigating(true);
    onNavigate(linkId);
  };

  const content = (
    <>
      {/* Copy shortlink */}
      <button
        type="button"
        onClick={handleCopy}
        className="box-border flex w-full max-w-full min-w-0 items-center gap-3 overflow-hidden rounded-lg border border-border bg-secondary p-3.5 text-left transition-colors hover:border-primary/40 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-card text-primary"
          aria-hidden="true"
        >
          {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-foreground">
            {copied ? "Tersalin!" : "Salin shortlink"}
          </span>
          <span className="block truncate text-xs text-muted-foreground">{shortUrl}</span>
        </span>
      </button>

      <div className="my-3 h-px bg-border" />

      {/* Navigate to donation gate */}
      <button
        type="button"
        onClick={handleNavigate}
        disabled={navigating}
        className="btn-primary flex w-full items-center justify-center gap-2 rounded-md px-4 py-3 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {navigating ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Mengalihkan…
          </>
        ) : (
          <>
            Lanjut ke donasi
            <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>
    </>
  );

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="box-border min-w-0 max-w-[360px] overflow-x-hidden rounded-xl p-6 sm:max-w-[360px]">
          <div className="mx-auto w-full min-w-0 max-w-[320px]">
            <DialogHeader className="gap-0 space-y-1.5 pr-8 text-left">
              <DialogTitle className="text-base leading-tight">
                {linkTitle}
              </DialogTitle>
              <DialogDescription className="text-sm">
                Salin shortlink atau lanjut ke halaman donasi.
              </DialogDescription>
            </DialogHeader>
            <div className="pt-3">{content}</div>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader className="text-left">
          <DrawerTitle className="sr-only">{linkTitle}</DrawerTitle>
          <DrawerDescription className="sr-only">
            Salin shortlink atau lanjut ke halaman donasi.
          </DrawerDescription>
          <h2 className="text-base font-bold leading-tight text-foreground">
            {linkTitle}
          </h2>
          <p className="text-sm text-muted-foreground">
            Salin shortlink atau lanjut ke halaman donasi.
          </p>
        </DrawerHeader>
        <div className="px-4 pb-6">{content}</div>
      </DrawerContent>
    </Drawer>
  );
};
