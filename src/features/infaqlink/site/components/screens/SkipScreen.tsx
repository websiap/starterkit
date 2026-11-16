/** @jsxImportSource react */
import { Logo } from "../Logo";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { useBrand } from "@/features/infaqlink/site/components/BrandProvider";

interface SkipScreenProps {
  targetLink: string;
  onBack: () => void;
}

export const SkipScreen = ({ targetLink, onBack }: SkipScreenProps) => {
  const brand = useBrand();
  const handleContinue = () => {
    window.location.href = targetLink;
  };

  return (
    <div className="min-h-screen flex flex-col items-center bg-secondary px-6 py-6 sm:px-8">
      {/* Logo — centered, above the card */}
      <header className="mb-6">
        <Logo />
      </header>

      {/* The gate card */}
      <main className="w-full max-w-md">
        <div className="rounded-xl bg-card p-7 shadow-card">
          {/* Hero — compact, centered, no big icon */}
          <section className="text-center mb-6">
            <h1 className="text-xl font-bold leading-tight text-foreground">
              Tidak masalah
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Kami memahami kondisi Anda saat ini.
              Terima kasih telah meluangkan waktu.
            </p>
          </section>

          {/* Quran quote — inside the card, Amiri */}
          <section className="rounded-lg border border-border bg-secondary p-5 space-y-2 mb-5">
            <p className="font-arabic text-base italic leading-relaxed text-foreground">
              "Sesungguhnya Allah tidak membebani seseorang melainkan sesuai
              dengan kesanggupannya"
            </p>
            <p className="text-sm font-medium text-primary">
              — QS. Al-Baqarah: 286
            </p>
          </section>

          {/* Continue — the single green CTA */}
          <section className="mb-4">
            <button
              type="button"
              onClick={handleContinue}
              className="btn-primary w-full flex items-center justify-center gap-2 px-6 py-2.5 text-sm"
            >
              Tetap lanjutkan ke konten
              <ExternalLink className="h-4 w-4" />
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
              Kembali ke pilihan donasi
            </button>
          </section>
        </div>
      </main>

      {/* Soft reminder — outside the card */}
      <p className="mt-6 max-w-md text-center text-sm text-muted-foreground">
        Jika suatu saat Anda berkenan, kami akan sangat senang menerima
        dukungan Anda untuk {brand.cause}.
      </p>
    </div>
  );
};
