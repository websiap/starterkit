/** @jsxImportSource react */
import { type ReactNode, createContext, useContext } from "react";
import { DEFAULT_BRAND, type PublicBrand, publicBrand, resolveBrand } from "@/features/infaqlink/brand";

const BrandContext = createContext<PublicBrand>(publicBrand(resolveBrand(DEFAULT_BRAND)));

/** Brand instansi ini (nama, logo, teks), diambil sekali di root layout. */
export function BrandProvider({ brand, children }: { brand: PublicBrand; children: ReactNode }) {
  return <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>;
}

export const useBrand = () => useContext(BrandContext);
