/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Logo } from "../Logo";
import { Input } from "@/ui/components/input";
import { ArrowLeft, Copy, Share2 } from "lucide-react";
import { useBrand } from "@/features/infaqlink/site/components/BrandProvider";

interface ShareGateScreenProps {
  onBack: () => void;
  onContinue: () => void;
  /** Override the share URL (e.g. short link /l/:id). Falls back to search params. */
  shareUrl?: string | undefined;
  /** Raw `link` search param of the current page, used when there is no short link. */
  linkParam?: string | null;
}

/** How long (ms) the "waiting" animation runs before the continue button unlocks. */
const SHARE_WAIT_MS = 5000;

export const ShareGateScreen = ({ onBack, onContinue, shareUrl: shareUrlProp, linkParam = null }: ShareGateScreenProps) => {
  const brand = useBrand();

  const [manualCopyVisible, setManualCopyVisible] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [isCopying, setIsCopying] = useState(false);

  /** Whether the user has triggered share/copy at all. */
  const [hasAttemptedShare, setHasAttemptedShare] = useState(false);
  /** Whether the waiting period has elapsed and the continue button is unlocked. */
  const [shareReady, setShareReady] = useState(false);

  const waitTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => {
    window.clearTimeout(waitTimer.current);
  }, []);

  const shareUrl = useMemo(() => {
    // Prefer explicit prop (short link) over search-param-derived URL
    if (shareUrlProp) return shareUrlProp;
    const base = `${window.location.origin}/`;
    if (!linkParam) return base;
    return `${base}?link=${encodeURIComponent(linkParam)}`;
  }, [shareUrlProp, linkParam]);

  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const canClipboardCopy =
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.writeText === "function";

  /** Start the "waiting for you to share" countdown animation. */
  const startShareWait = () => {
    window.clearTimeout(waitTimer.current);
    setHasAttemptedShare(true);
    setShareReady(false);
    waitTimer.current = window.setTimeout(() => setShareReady(true), SHARE_WAIT_MS);
  };

  const handleShare = async () => {
    setManualCopyVisible(false);
    startShareWait();

    if (!canNativeShare) {
      toast.message("Fitur share tidak tersedia di perangkat ini. Silakan salin link.");
      return;
    }

    try {
      setIsSharing(true);
      await navigator.share({
        title: brand.name,
        text: "Bantu sebarkan kebaikan — klik untuk ikut berdonasi.",
        url: shareUrl,
      });
      toast.success("Siap! Link sudah terbuka untuk dibagikan");
    } catch {
      toast.message("Tidak apa-apa — Anda tetap bisa lanjut setelah mencoba share.");
    } finally {
      setIsSharing(false);
    }
  };

  const handleCopy = async () => {
    setManualCopyVisible(false);

    if (!canClipboardCopy) {
      setManualCopyVisible(true);
      toast.error("Clipboard tidak didukung. Silakan salin manual dari kolom.");
      startShareWait();
      return;
    }

    try {
      setIsCopying(true);
      await navigator.clipboard.writeText(shareUrl);
      toast.success("URL disalin — silakan bagikan ke teman");
    } catch {
      setManualCopyVisible(true);
      toast.error("Gagal menyalin otomatis. Silakan salin manual dari kolom.");
    } finally {
      setIsCopying(false);
      startShareWait();
    }
  };

  const continueDisabled = !shareReady;

  return (
    <div className="min-h-screen flex flex-col items-center bg-secondary px-6 py-6 sm:px-8">
      {/* Logo — centered, above the card */}
      <header className="mb-6">
        <Logo />
      </header>

      {/* The gate card */}
      <main className="w-full max-w-md">
        <div className="rounded-xl bg-card p-7 shadow-card">
          {/* Hero — compact, centered */}
          <section className="text-center mb-6">
            <h1 className="text-xl font-bold leading-tight text-foreground">
              Sebelum melanjutkan
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Bantu sebarkan kebaikan dengan membagikan link ini.
              Setelah itu, Anda bisa lanjut ke konten.
            </p>
          </section>

          {/* Link box — inside the card */}
          <section className="mb-5">
            <div className="rounded-lg border border-border bg-secondary p-4 text-left">
              <p className="text-xs text-muted-foreground">Link yang dibagikan</p>
              <p className="mt-1.5 text-sm font-mono text-foreground break-all">
                {shareUrl}
              </p>

              {!canNativeShare && (
                <p className="mt-3 text-sm text-muted-foreground">
                  Fitur share tidak tersedia di perangkat ini. Gunakan tombol salin.
                </p>
              )}

              {manualCopyVisible && (
                <div className="mt-4 space-y-2">
                  <Input
                    readOnly
                    value={shareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="font-mono text-xs"
                  />
                  <p className="text-xs text-muted-foreground">
                    Tekan dan tahan untuk memilih, lalu salin.
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* Share + Copy buttons */}
          <section className="grid grid-cols-2 gap-2.5 mb-4">
            <button
              type="button"
              onClick={handleShare}
              disabled={isSharing}
              className="btn-primary flex items-center justify-center gap-2 px-4 py-2.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Share2 className="h-4 w-4" />
              {isSharing ? "Membuka..." : "Share"}
            </button>

            <button
              type="button"
              onClick={handleCopy}
              disabled={isCopying}
              className="btn-secondary flex items-center justify-center gap-2 px-4 py-2.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Copy className="h-4 w-4" />
              {isCopying ? "Menyalin..." : "Copy"}
            </button>
          </section>

          {/* Continue — Dakwah Blue brand ink, not green CTA.
              After share/copy, shows a progress bar for SHARE_WAIT_MS,
              then unlocks. */}
          <section className="mb-4">
            <button
              type="button"
              onClick={onContinue}
              disabled={continueDisabled}
              className="relative w-full overflow-hidden flex items-center justify-center gap-2 rounded-md bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-deep disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {/* Progress fill — animates 0→100% over SHARE_WAIT_MS */}
              {hasAttemptedShare && !shareReady && (
                <span
                  className="share-wait-fill absolute inset-y-0 left-0 bg-primary-deep"
                  style={{ opacity: 0.3 }}
                  key={Date.now()}
                />
              )}
              <span className="relative">
                {!hasAttemptedShare
                  ? "Bagikan dulu untuk lanjut"
                  : shareReady
                    ? "Saya sudah share!"
                    : "Menunggu share..."}
              </span>
            </button>
          </section>

          {/* Divider + back — text link */}
          <div className="h-px bg-border mb-4" />
          <section className="text-center">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground ring-focus rounded"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali
            </button>
          </section>
        </div>
      </main>
    </div>
  );
};
