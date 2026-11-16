/** @jsxImportSource react */
import { useState } from "react";
import { DonationCard } from "../DonationCard";
import { Logo } from "../Logo";
import { Input } from "@/ui/components/input";
import { toTerbilangRupiah } from "@/features/infaqlink/site/lib/terbilang";
import { useBrand } from "@/features/infaqlink/site/components/BrandProvider";

interface DonationSelectionProps {
  onSelectAmount: (amount: number) => void;
  onSkip: () => void;
  isLoading: boolean;
  /** Preset amounts, set by admins in Pengaturan. */
  amounts?: number[];
  /** Smallest custom amount, set by admins in Pengaturan. */
  minAmount?: number;
}

const DEFAULT_AMOUNTS = [5000, 10000, 25000, 100000];
const DEFAULT_MIN = 5000;

/**
 * Variant C — Card-Centered Focus.
 *
 * Everything lives inside one white card on an off-white background.
 * Logo centered above the card. Hadith + footer below.
 * Skip is a text link after a divider — clearly not a donation option.
 */
export const DonationSelection = ({
  onSelectAmount,
  onSkip,
  isLoading,
  amounts: DONATION_AMOUNTS = DEFAULT_AMOUNTS,
  minAmount: MIN_CUSTOM_AMOUNT = DEFAULT_MIN,
}: DonationSelectionProps) => {
  const brand = useBrand();
  const [selectedAmount, setSelectedAmount] = useState<number | null>(null);
  const [selectedType, setSelectedType] = useState<"preset" | "custom" | null>(null);
  const [customAmountInput, setCustomAmountInput] = useState("");
  const [customAmountError, setCustomAmountError] = useState<string | null>(null);

  const handleSelectDonation = (amount: number) => {
    if (isLoading) return;
    setSelectedType("preset");
    setSelectedAmount(amount);
    setCustomAmountError(null);
    onSelectAmount(amount);
  };

  const formatWithThousandDots = (value: string) => {
    const digitsOnly = value.replace(/[^\d]/g, "");
    if (!digitsOnly) return "";
    const withDots = digitsOnly.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return `Rp ${withDots}`;
  };

  const parseCustomAmount = (value: string) => {
    const digitsOnly = value.replace(/[^\d]/g, "");
    if (!digitsOnly) return 0;
    return Number.parseInt(digitsOnly, 10);
  };

  const handleUseCustomAmount = () => {
    if (isLoading) return;

    const amount = parseCustomAmount(customAmountInput);

    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setCustomAmountError("Masukkan nominal yang valid.");
      return;
    }

    if (amount < MIN_CUSTOM_AMOUNT) {
      setCustomAmountError(`Minimal nominal Rp${MIN_CUSTOM_AMOUNT.toLocaleString("id-ID")}.`);
      return;
    }

    setSelectedType("custom");
    setSelectedAmount(null);
    setCustomAmountError(null);
    onSelectAmount(amount);
  };

  const customAmountValue = parseCustomAmount(customAmountInput);
  const customAmountTerbilang = Number.isSafeInteger(customAmountValue) && customAmountValue > 0 ? toTerbilangRupiah(customAmountValue) : "";

  return (
    <div className="min-h-screen flex flex-col items-center bg-secondary px-6 py-6 sm:px-8">
      {/* Logo — centered, above the card */}
      <header className="mb-6">
        <Logo />
      </header>

      {/* The gate card — contains hero, amounts, custom, skip */}
      <main className="w-full max-w-md">
        <div className="rounded-xl bg-card p-7 shadow-card">
          {/* Hero — compact, centered */}
          <section className="text-center mb-6">
            <h1 className="text-xl font-bold leading-tight text-foreground">
              Dukung {brand.cause}, lanjut ke konten
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Pilih kontribusi — atau lanjut tanpa berdonasi.
            </p>
          </section>

          {/* Amount grid 2×2 */}
          <section className="grid grid-cols-2 gap-2.5 mb-4">
            {DONATION_AMOUNTS.map((amount) => (
              <DonationCard
                key={amount}
                amount={amount}
                selected={selectedType === "preset" && selectedAmount === amount}
                onClick={() => handleSelectDonation(amount)}
              />
            ))}
          </section>

          {/* Custom amount — inline, no separate panel */}
          <section className="mb-5">
            <div className="flex gap-2">
              <Input
                inputMode="numeric"
                aria-label="Nominal donasi lain"
                placeholder="Nominal lain"
                value={customAmountInput}
                onChange={(e) => {
                  setCustomAmountInput(formatWithThousandDots(e.target.value));
                  if (customAmountError) setCustomAmountError(null);
                  setSelectedType(null);
                }}
                disabled={isLoading}
                aria-invalid={!!customAmountError}
                aria-describedby="custom-amount-help"
                className="h-10 bg-background px-3 py-2 text-sm shadow-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              />
              <button
                type="button"
                onClick={handleUseCustomAmount}
                disabled={isLoading}
                className="btn-primary shrink-0 px-5 py-2.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Lanjut
              </button>
            </div>

            {customAmountError ? (
              <p id="custom-amount-help" className="mt-1.5 text-xs text-destructive">
                {customAmountError}
              </p>
            ) : (
              <p id="custom-amount-help" className="mt-1.5 text-xs text-muted-foreground">
                Minimal Rp{MIN_CUSTOM_AMOUNT.toLocaleString("id-ID")}
                {customAmountTerbilang && ` · ${customAmountTerbilang}`}
              </p>
            )}
          </section>

          {/* Divider + skip — text link, clearly not a donation option */}
          <div className="h-px bg-border mb-4" />
          <section className="text-center">
            <button
              type="button"
              onClick={onSkip}
              disabled={isLoading}
              className="text-sm text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed ring-focus rounded"
            >
              Lewati, lanjut ke konten →
            </button>
          </section>
        </div>
      </main>

      {/* Hadith — outside the card, below */}
      <section className="mt-6 text-center">
        <p className="font-arabic text-sm italic text-muted-foreground">
          "Sedekah tidak akan mengurangi harta"
        </p>
        <p className="text-xs text-muted-foreground mt-0.5">— HR. Muslim</p>
      </section>

      {/* Footer */}
      <footer className="mt-4 text-center">
        <p className="text-xs text-muted-foreground">
          © {new Date().getFullYear()} {brand.name}
        </p>
      </footer>
    </div>
  );
};
