/** @jsxImportSource react */
import { useEffect } from "react";
import { Logo } from "@/features/infaqlink/site/components/Logo";

export const NotFound = () => {
  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", window.location.pathname);
  }, []);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center">
      <div className="mb-8">
        <Logo />
      </div>
      <div className="space-y-3">
        <h1 className="text-4xl font-bold text-foreground">404</h1>
        <p className="text-base text-muted-foreground">Halaman tidak ditemukan</p>
        <a
          href="/"
          className="inline-block text-sm font-medium text-primary underline underline-offset-4 hover:text-primary-deep"
        >
          Kembali ke Beranda
        </a>
      </div>
    </div>
  );
};

