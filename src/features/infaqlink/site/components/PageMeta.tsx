/** @jsxImportSource react */
import { useBrand } from "@/features/infaqlink/site/components/BrandProvider";
import { pageTitle } from "@/features/infaqlink/brand";

/**
 * <title> dan judul sosial per halaman; React memindahkannya ke <head>.
 * `section` menjadi "<section> · <nama produk>"; tanpa section dipakai judul beranda.
 */
export function PageMeta({ section }: { section?: string }) {
  const brand = useBrand();
  const title = section ? `${section} · ${brand.productName}` : pageTitle(brand);
  return (
    <>
      <title>{title}</title>
      <meta property="og:title" content={title} />
      <meta name="twitter:title" content={title} />
    </>
  );
}
