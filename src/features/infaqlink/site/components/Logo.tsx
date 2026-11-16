/** @jsxImportSource react */
import { useBrand } from "@/features/infaqlink/site/components/BrandProvider";

/**
 * Logo instansi untuk gate dan halaman admin: gambar, wordmark dua warna, dan tagline.
 * Semuanya dari brand (Pengaturan > Brand).
 */
interface LogoProps {
  /** Render the sub-label under the wordmark. Defaults to true. */
  withSubLabel?: boolean;
  /** Size of the logo image in pixels. Defaults to 40. */
  markSize?: number;
  className?: string;
}

export const Logo = ({ withSubLabel = true, markSize = 40, className }: LogoProps) => {
  const brand = useBrand();
  return (
    <div className={`flex items-center gap-3 ${className ?? ""}`}>
      <img
        src={brand.logoUrl}
        alt={brand.name}
        width={markSize}
        height={markSize}
        className="shrink-0 rounded-md"
      />
      <span className="flex flex-col leading-tight">
        <span className="text-lg font-bold tracking-tight text-primary">
          {brand.nameMain}<span className="text-foreground">{brand.nameAccent}</span>
        </span>
        {withSubLabel && brand.tagline && (
          <span className="text-xs text-muted-foreground">{brand.tagline}</span>
        )}
      </span>
    </div>
  );
};
