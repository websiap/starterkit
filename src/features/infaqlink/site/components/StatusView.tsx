/** @jsxImportSource react */
import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { QRCode } from "@/features/infaqlink/site/components/QRCode";
import { Logo } from "@/features/infaqlink/site/components/Logo";
import { LoadingSpinner } from "@/features/infaqlink/site/components/LoadingSpinner";
import { PaidMessage } from "@/features/infaqlink/site/components/PaidMessage";
import { SuccessCheckmark } from "@/features/infaqlink/site/components/SuccessCheckmark";
import {
  Smartphone,
  Download,
  ExternalLink,
  Clock,
  AlertCircle,
  CreditCard,
  RefreshCw,
  Copy,
  Check,
  Share2,
  List,
} from "lucide-react";
import { CountdownTimer } from "@/features/infaqlink/site/components/CountdownTimer";
import { usePaymentStatus } from "@/features/infaqlink/site/hooks/usePaymentStatus";
import { loadDuitkuPopScript, openDuitkuPopup } from "@/features/infaqlink/site/lib/duitkuPop";
import { downloadQrPng } from "@/features/infaqlink/site/lib/qr";
import { useBrand } from "@/features/infaqlink/site/components/BrandProvider";
import { contentUrl, gateReturnUrl } from "@/features/infaqlink/site/lib/public-navigation";

const formatRupiah = (amount: number): string => {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
};

interface StatusViewProps {
  orderId: string;
  /** Raw search params of the page. */
  query: string;
}

export const StatusView = ({ orderId, query }: StatusViewProps) => {
  const brand = useBrand();
  const searchParams = new URLSearchParams(query);
  const navigate = useNavigate();
  const [isExpiredLocal, setIsExpiredLocal] = useState(false);
  const [popScriptReady, setPopScriptReady] = useState(false);
  const [popScriptError, setPopScriptError] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const autoOpenAttempted = useRef(false);
  const contentRedirected = useRef(false);

  const {
    data: statusData,
    isLoading,
    isError,
    refetch,
  } = usePaymentStatus(orderId);

  const error = isError
    ? "Gagal mengambil status pembayaran"
    : statusData?.status === "error" || statusData?.status === "not_found"
    ? statusData.status === "not_found"
      ? "Transaksi tidak ditemukan"
      : "Terjadi kesalahan"
    : null;

  const linkIdParam = searchParams.get("id");
  // Only the server's word: a `link` in this page's address could lead anywhere.
  const resolvedContentLink = contentUrl(statusData?.link);

  // Short link for sharing (only available when arrived via /l/:id)
  const shortShareUrl = linkIdParam
    ? `${window.location.origin}/l/${encodeURIComponent(linkIdParam)}`
    : null;

  const getRemainingSeconds = useCallback(() => {
    if (statusData?.expiresAt) {
      const expiresAtDate = new Date(
        statusData.expiresAt.replace(" ", "T") + "+07:00"
      );
      return Math.max(0, Math.floor((expiresAtDate.getTime() - Date.now()) / 1000));
    }
    if (!statusData?.datetime) return 0;
    const dateStr = statusData.datetime.replace(" ", "T") + "+07:00";
    const createdAt = new Date(dateStr);
    const expiresAt = new Date(createdAt.getTime() + 10 * 60 * 1000);
    return Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  }, [statusData?.expiresAt, statusData?.datetime]);

  const refetchStatus = useCallback(() => {
    if (!orderId) return;
    void refetch();
  }, [refetch, orderId]);

  const redirectToContent = useCallback(() => {
    if (!resolvedContentLink || contentRedirected.current) return;
    contentRedirected.current = true;
    window.location.assign(resolvedContentLink);
  }, [resolvedContentLink]);

  const handleCopyLink = useCallback(async () => {
    if (!resolvedContentLink) return;
    try {
      await navigator.clipboard.writeText(resolvedContentLink);
      setLinkCopied(true);
      toast.success("Link konten disalin");
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      toast.error("Gagal menyalin link");
    }
  }, [resolvedContentLink]);

  const [shortLinkCopied, setShortLinkCopied] = useState(false);

  const handleCopyShortLink = useCallback(async () => {
    if (!shortShareUrl) return;
    try {
      await navigator.clipboard.writeText(shortShareUrl);
      setShortLinkCopied(true);
      toast.success("Shortlink disalin");
      setTimeout(() => setShortLinkCopied(false), 2000);
    } catch {
      toast.error("Gagal menyalin shortlink");
    }
  }, [shortShareUrl]);

  const handleShareShortLink = useCallback(async () => {
    if (!shortShareUrl) return;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: brand.name,
          text: "Bantu sebarkan kebaikan — klik untuk ikut berdonasi.",
          url: shortShareUrl,
        });
      } catch {
        // User cancelled share — no action needed
      }
    } else {
      // Fallback to copy
      handleCopyShortLink();
    }
  }, [shortShareUrl, handleCopyShortLink, brand.name]);

  const handleOpenPopup = useCallback(() => {
    if (!statusData?.reference) return;
    const opened = openDuitkuPopup(statusData.reference, {
      onSuccess: () => {
        toast.info("Pembayaran diproses. Memverifikasi status pembayaran…");
        refetchStatus();
      },
      onPending: () => {
        toast.info("Pembayaran sedang diproses.");
        refetchStatus();
      },
      onError: () => {
        toast.error("Terjadi kesalahan pada pembayaran. Silakan coba lagi.");
      },
      onClose: () => {
        toast("Popup ditutup. Anda bisa membukanya lagi.");
      },
    });
    if (!opened) {
      toast.error("Popup tidak dapat dibuka. Pastikan pop-up tidak diblokir browser.");
    }
  }, [statusData?.reference, refetchStatus]);

  // Load Duitku Pop script when flow is pop
  useEffect(() => {
    if (statusData?.flow !== "pop" || statusData.status !== "pending") return;
    if (!statusData.popScriptUrl) {
      setPopScriptError(true);
      return;
    }
    setPopScriptError(false);
    loadDuitkuPopScript(statusData.popScriptUrl)
      .then(() => setPopScriptReady(true))
      .catch(() => setPopScriptError(true));
  }, [statusData?.flow, statusData?.status, statusData?.popScriptUrl]);

  // Auto-open popup once when open=1 is present
  useEffect(() => {
    if (autoOpenAttempted.current) return;
    if (!popScriptReady) return;
    if (statusData?.flow !== "pop") return;
    if (statusData?.status !== "pending") return;
    if (searchParams.get("open") !== "1") return;
    autoOpenAttempted.current = true;
    handleOpenPopup();
  }, [popScriptReady, statusData?.flow, statusData?.status, query, handleOpenPopup]);

  useEffect(() => {
    if (statusData?.flow !== "pop") return;
    if (searchParams.get("resultCode") !== "00") return;
    refetchStatus();
  }, [statusData?.flow, query, refetchStatus]);

  const handleDownloadQR = async () => {
    if (!statusData?.qrString) return;
    try {
      await downloadQrPng(statusData.qrString, `infaq-qr-${orderId}.png`);
    } catch (e) {
      alert("Gagal menyimpan QR Code");
    }
  };

  if (isLoading && !statusData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-secondary">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center bg-secondary px-6 py-6 sm:px-8">
        <header className="mb-6">
          <Logo />
        </header>
        <main className="w-full max-w-md">
          <div className="rounded-xl bg-card p-7 shadow-card text-center">
            <p className="text-sm text-destructive font-medium mb-4">{error}</p>
            <button
              type="button"
              onClick={() => navigate("/")}
              className="text-sm text-primary underline underline-offset-4 hover:text-primary-deep"
            >
              Kembali ke Beranda
            </button>
          </div>
        </main>
      </div>
    );
  }

  const isPop = statusData?.flow === "pop";

  return (
    <div className="min-h-screen flex flex-col items-center bg-secondary px-6 py-6 sm:px-8">
      <header className="mb-6">
        <Logo />
      </header>

      <main className="w-full max-w-md">
        <div className="rounded-xl bg-card p-7 shadow-card">
          {statusData?.status === "paid" ? (
            <div className="text-center space-y-5 animate-fade-in">
              <div className="flex justify-center">
                <SuccessCheckmark />
              </div>
              <div className="space-y-2">
                <PaidMessage flow={statusData.flow} amount={Number(statusData.amount)} />
                {resolvedContentLink && (
                  <p className="text-xs text-muted-foreground">
                    Simpan atau salin link konten di bawah, lalu lanjutkan
                    kapan saja.
                  </p>
                )}
              </div>
              {!resolvedContentLink && (
                <button
                  type="button"
                  onClick={() => navigate("/links")}
                  className="btn-primary w-full flex items-center justify-center gap-2 px-6 py-2.5 text-sm"
                >
                  <List className="h-4 w-4" />
                  Lihat daftar materi
                </button>
              )}
              {resolvedContentLink && (
                <div className="space-y-3 pt-2">
                  <div className="flex items-center gap-2 rounded-md border border-border bg-secondary p-3 text-left">
                    <span className="flex-1 truncate text-sm font-mono text-muted-foreground">
                      {resolvedContentLink}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-secondary"
                    >
                      {linkCopied ? (
                        <>
                          <Check className="h-4 w-4" /> Disalin
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" /> Salin
                        </>
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      redirectToContent();
                    }}
                    className="btn-primary w-full flex items-center justify-center gap-2 px-6 py-2.5 text-sm"
                  >
                    Lanjutkan ke Konten
                    <ExternalLink className="h-4 w-4" />
                  </button>

                  {/* Share shortlink + see other content */}
                  {shortShareUrl && (
                    <>
                      <div className="h-px bg-border my-1" />
                      <p className="text-xs text-muted-foreground text-center pt-1">
                        Bagikan link donasi ini atau lihat konten lainnya
                      </p>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={handleShareShortLink}
                          className="btn-secondary flex items-center justify-center gap-2 px-4 py-2.5 text-sm"
                        >
                          <Share2 className="h-4 w-4" />
                          {shortLinkCopied ? "Tersalin!" : "Share link"}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate("/links")}
                          className="btn-secondary flex items-center justify-center gap-2 px-4 py-2.5 text-sm"
                        >
                          <List className="h-4 w-4" />
                          Konten lainnya
                        </button>
                      </div>
                    </>
                  )}

                  {/* Fallback: show "Konten lainnya" even without shortlink */}
                  {!shortShareUrl && (
                    <button
                      type="button"
                      onClick={() => navigate("/links")}
                      className="text-sm text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground ring-focus rounded"
                    >
                      Lihat konten lainnya
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : statusData?.status === "expired" || statusData?.status === "failed" || statusData?.status === "cancelled" || isExpiredLocal ? (
            <div className="text-center space-y-4 animate-fade-in">
              <div className="flex justify-center">
                <div className="w-14 h-14 bg-secondary rounded-full flex items-center justify-center">
                  <AlertCircle className="w-7 h-7 text-destructive" />
                </div>
              </div>
              <h2 className="text-xl font-bold text-foreground">
                {statusData?.status === "failed" ? "Pembayaran gagal" : statusData?.status === "cancelled" ? "Pembayaran dibatalkan" : "Pembayaran kedaluwarsa"}
              </h2>
              <p className="text-sm text-muted-foreground">
                Pembayaran ini tidak dapat dilanjutkan. Silakan buat pembayaran baru.
              </p>
              <button
                type="button"
                onClick={() => void navigate(gateReturnUrl(resolvedContentLink, linkIdParam))}
                className="btn-primary w-full flex items-center justify-center gap-2 px-6 py-2.5 text-sm"
              >
                Buat pembayaran baru
              </button>
            </div>
          ) : isPop ? (
            // Pop pending UI — single card
            <div className="space-y-5 animate-fade-in">
              {/* Summary */}
              <div className="rounded-lg border border-border bg-secondary p-4">
                <div className="mb-4 space-y-2">
                  <h2 className="text-base font-bold text-foreground">
                    Status pembayaran
                  </h2>
                  <div className="inline-flex">
                    <CountdownTimer
                      initialSeconds={getRemainingSeconds()}
                      onComplete={() => setIsExpiredLocal(true)}
                    />
                  </div>
                </div>
                <div className="space-y-2 text-sm text-muted-foreground">
                  <div className="grid grid-cols-[76px_minmax(0,1fr)] items-center gap-3">
                    <span>Nominal</span>
                    <span className="text-right font-bold text-foreground">
                      {formatRupiah(Number(statusData?.amount))}
                    </span>
                  </div>
                  <div className="grid grid-cols-[76px_minmax(0,1fr)] items-center gap-3">
                    <span>Order ID</span>
                    <span className="truncate text-right text-xs font-mono">{orderId}</span>
                  </div>
                  <div className="grid grid-cols-[76px_minmax(0,1fr)] items-center gap-3">
                    <span>Status</span>
                    <span className="flex items-center justify-end gap-1 font-bold text-primary">
                      <Clock className="w-4 h-4" /> Menunggu
                    </span>
                  </div>
                </div>
              </div>

              {/* Action */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-primary" /> Selesaikan pembayaran
                </h3>

                {popScriptError ? (
                  <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 space-y-2">
                    <div className="text-sm text-destructive flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      Gagal memuat metode pembayaran
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Periksa koneksi internet Anda, lalu coba lagi.
                    </p>
                  </div>
                ) : !popScriptReady ? (
                  <div className="rounded-lg border border-border bg-secondary p-4 space-y-3">
                    <div className="flex items-center gap-3">
                      <LoadingSpinner size="sm" />
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-foreground">
                          Sedang menyiapkan metode pembayaran…
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Jendela pembayaran akan terbuka otomatis.
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="text-sm text-muted-foreground">
                      Klik tombol di bawah untuk membuka jendela pembayaran dan memilih
                      metode yang Anda inginkan.
                    </p>
                    <button
                      type="button"
                      onClick={handleOpenPopup}
                      className="btn-primary w-full flex items-center justify-center gap-2 px-6 py-2.5 text-sm"
                    >
                      <CreditCard className="h-4 w-4" />
                      Buka pembayaran
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => void navigate(gateReturnUrl(resolvedContentLink, linkIdParam, statusData?.amount))}
                  className="btn-secondary w-full flex items-center justify-center gap-2 px-6 py-2.5 text-sm"
                >
                  <RefreshCw className="w-4 h-4" /> Pilih ulang metode
                </button>

                <ol className="space-y-1.5 text-muted-foreground text-sm list-decimal list-inside pt-1">
                  <li>Klik "Buka pembayaran" di atas</li>
                  <li>Pilih metode pembayaran di popup</li>
                  <li>Selesaikan pembayaran sesuai instruksi</li>
                  <li>Halaman ini akan otomatis terupdate</li>
                </ol>
              </div>
            </div>
          ) : (
            // QRIS pending UI — single card
            <div className="space-y-5 animate-fade-in">
              {/* Summary */}
              <div className="rounded-lg border border-border bg-secondary p-4">
                <div className="mb-4 space-y-2">
                  <h2 className="text-base font-bold text-foreground">
                    Status pembayaran
                  </h2>
                  <div className="inline-flex">
                    <CountdownTimer
                      initialSeconds={getRemainingSeconds()}
                      onComplete={() => setIsExpiredLocal(true)}
                    />
                  </div>
                </div>
                <div className="space-y-2 text-sm text-muted-foreground">
                  <div className="grid grid-cols-[76px_minmax(0,1fr)] items-center gap-3">
                    <span>Nominal</span>
                    <span className="text-right font-bold text-foreground">
                      {formatRupiah(Number(statusData?.amount))}
                    </span>
                  </div>
                  <div className="grid grid-cols-[76px_minmax(0,1fr)] items-center gap-3">
                    <span>Order ID</span>
                    <span className="truncate text-right text-xs font-mono">{orderId}</span>
                  </div>
                  <div className="grid grid-cols-[76px_minmax(0,1fr)] items-center gap-3">
                    <span>Status</span>
                    <span className="flex items-center justify-end gap-1 font-bold text-primary">
                      <Clock className="w-4 h-4" /> Menunggu
                    </span>
                  </div>
                </div>
              </div>

              {statusData?.qrString && (
                <div className="flex flex-col items-center space-y-3">
                  <QRCode data={statusData.qrString} size={240} />
                  <div className="text-center space-y-0.5">
                    <p className="text-xs text-muted-foreground">Reference</p>
                    <p className="text-sm font-mono font-bold text-foreground bg-secondary px-3 py-1 rounded-md border border-border">
                      {statusData.reference}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadQR}
                    className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium text-primary transition-colors hover:bg-secondary ring-focus"
                  >
                    <Download className="h-4 w-4" /> Simpan QR Code
                  </button>
                </div>
              )}

              {/* Instructions */}
              <div className="rounded-lg border border-border bg-secondary p-4 space-y-3">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-primary" /> Cara bayar
                </h3>
                <ol className="space-y-1.5 text-sm text-muted-foreground list-decimal list-inside">
                  <li>Scan QR code di atas</li>
                  <li>Konfirmasi nominal &amp; bayar</li>
                  <li>Halaman ini akan otomatis terupdate</li>
                </ol>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

