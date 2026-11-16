/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DonationSelection } from "@/features/infaqlink/site/components/screens/DonationSelection";
import { SkipScreen } from "@/features/infaqlink/site/components/screens/SkipScreen";
import { ShareGateScreen } from "@/features/infaqlink/site/components/screens/ShareGateScreen";
import { PaymentMethodDialog } from "@/features/infaqlink/site/components/screens/PaymentMethodDialog";
import { recordGateView } from "@/features/infaqlink/site/lib/gate-view";
import { useBrand } from "@/features/infaqlink/site/components/BrandProvider";
import { contentUrl } from "@/features/infaqlink/site/lib/public-navigation";

type Screen = "selection" | "shareGate" | "skip";

interface GateProps {
  /** Preset amounts and minimum from Pengaturan. */
  amounts?: number[];
  minAmount?: number;
  /** Override the target link (used by /l/:id short-link route). */
  targetLink?: string;
  /** Override the share URL (used by /l/:id to share the short link). */
  shareUrl?: string;
  /** Link ID from /l/:id route, passed to StatusPage for shortlink sharing. */
  linkId?: string;
  /** Raw search params of the page: `link`, `method`, `amount`. */
  linkParam?: string | null;
  methodParam?: string | null;
  amountParam?: string | null;
}

export const Gate = ({
  amounts,
  minAmount,
  targetLink: targetLinkProp,
  shareUrl: shareUrlProp,
  linkId,
  linkParam = null,
  methodParam = null,
  amountParam = null,
}: GateProps) => {
  const brand = useBrand();
  const navigate = useNavigate();
  const [currentScreen, setCurrentScreen] = useState<Screen>("selection");
  const [shareConfirmed, setShareConfirmed] = useState(false);
  const [methodDialogOpen, setMethodDialogOpen] = useState(false);
  const [pendingAmount, setPendingAmount] = useState<number | null>(null);
  const [loadingMethod, setLoadingMethod] = useState<"qris" | "pop" | "voucher" | null>(null);
  const viewRecorded = useRef(false);

  const decodedTargetLink = contentUrl(targetLinkProp ?? linkParam, brand.homeUrl);

  // Share URL — prefer prop (short link), else build from search params
  const shareUrl = shareUrlProp ?? null;

  useEffect(() => {
    if (viewRecorded.current) return;
    viewRecorded.current = true;
    recordGateView(linkId);
  }, [linkId]);

  // If arriving with method=1 & amount (e.g. from "Pilih Ulang Metode" on
  // StatusPage), skip amount selection and open the method dialog directly.
  useEffect(() => {
    if (methodParam !== "1") return;
    if (!amountParam) return;
    const amount = Number(amountParam);
    if (!Number.isSafeInteger(amount) || amount < (minAmount ?? 5000)) return;
    setPendingAmount(amount);
    setMethodDialogOpen(true);
  }, [methodParam, amountParam, minAmount]);

  const handleSelectAmount = (amount: number) => {
    setPendingAmount(amount);
    setMethodDialogOpen(true);
  };

  const createPayment = async (flow: "qris" | "pop" | "voucher") => {
    if (!pendingAmount || loadingMethod) return;
    setLoadingMethod(flow);
    try {
      let voucherCode: string | undefined;
      if (flow === "voucher") {
        voucherCode = window.prompt("Masukkan kode voucher")?.trim();
        if (!voucherCode) {
          setLoadingMethod(null);
          return;
        }
      }
      const response = await fetch("/api/create-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: pendingAmount, link: decodedTargetLink, flow, voucherCode, linkId }),
      });
      const data = (await response.json()) as { success?: boolean; merchantOrderId?: string; error?: string };
      if (response.ok && data.success && data.merchantOrderId) {
        setMethodDialogOpen(false);
        const encodedLink = encodeURIComponent(decodedTargetLink);
        const idParam = linkId ? `&id=${encodeURIComponent(linkId)}` : "";
        if (flow === "pop") {
          void navigate(`/status/${encodeURIComponent(data.merchantOrderId)}?open=1&link=${encodedLink}${idParam}`);
        } else {
          void navigate(`/status/${encodeURIComponent(data.merchantOrderId)}?link=${encodedLink}${idParam}`);
        }
      } else {
        console.error("Payment creation failed:", data.error);
        alert(data.error || "Gagal membuat pembayaran. Silakan coba lagi.");
      }
    } catch (error) {
      console.error("Error calling create-payment API:", error);
      alert("Terjadi kesalahan sistem. Silakan coba lagi.");
    } finally {
      setLoadingMethod(null);
    }
  };

  const handleSkip = () => {
    setCurrentScreen(shareConfirmed ? "skip" : "shareGate");
  };

  const handleShareGateContinue = () => {
    setShareConfirmed(true);
    setCurrentScreen("skip");
  };

  const handleBack = () => {
    setCurrentScreen("selection");
  };

  return (
    <>
      {currentScreen === "selection" && (
        <DonationSelection
          onSelectAmount={handleSelectAmount}
          onSkip={handleSkip}
          isLoading={loadingMethod !== null}
          {...(amounts ? { amounts } : {})}
          {...(minAmount ? { minAmount } : {})}
        />
      )}

      {currentScreen === "shareGate" && (
        <ShareGateScreen
          onBack={handleBack}
          onContinue={handleShareGateContinue}
          shareUrl={shareUrl ?? undefined}
          linkParam={linkParam}
        />
      )}

      {currentScreen === "skip" && (
        <SkipScreen targetLink={decodedTargetLink} onBack={handleBack} />
      )}

      <PaymentMethodDialog
        open={methodDialogOpen}
        onOpenChange={setMethodDialogOpen}
        onSelectQris={() => createPayment("qris")}
        onSelectPop={() => createPayment("pop")}
        onSelectVoucher={() => createPayment("voucher")}
        loadingMethod={loadingMethod}
      />
    </>
  );
};
