/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePublicLinks } from "@/features/infaqlink/site/hooks/usePublicLinks";
import { Logo } from "@/features/infaqlink/site/components/Logo";
import { LinkActionDialog } from "@/features/infaqlink/site/components/screens/LinkActionDialog";
import { useBrand } from "@/features/infaqlink/site/components/BrandProvider";

/**
 * Public /links page — Card-Centered Focus (Variant C).
 *
 * Lists all donation links in a single white card on off-white background.
 * Clicking a link opens a dialog/drawer to copy the shortlink or navigate
 * to the donation gate. Infinite scroll loads more links as the user scrolls.
 */
export const LinksList = () => {
  const brand = useBrand();
  const navigate = useNavigate();
  const { data, isLoading, isError, error, hasNextPage, isFetchingNextPage, fetchNextPage } =
    usePublicLinks();

  const [selectedLink, setSelectedLink] = useState<{ id: string; title: string } | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Infinite scroll via IntersectionObserver
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchNextPage();
        }
      },
      { rootMargin: "100px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const links = data;

  return (
    <div className="min-h-screen flex flex-col items-center bg-secondary px-6 py-6 sm:px-8">
      {/* Logo — centered, above the card */}
      <header className="mb-6">
        <Logo />
      </header>

      {/* The card — contains hero + link list */}
      <main className="w-full max-w-md">
        <div className="rounded-xl bg-card p-7 shadow-card">
          {/* Hero — compact, centered */}
          <section className="text-center mb-5">
            <h1 className="text-xl font-bold leading-tight text-foreground">
              Pilih link donasi
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Tap salah satu untuk lanjut ke halaman donasi.
            </p>
          </section>

          {/* Link list */}
          {isLoading ? (
            <div className="py-8 text-center">
              <div className="inline-block h-5 w-5 animate-spin-slow rounded-full border-2 border-border border-t-primary align-middle" />
              <p className="mt-2 text-sm text-muted-foreground">Memuat link…</p>
            </div>
          ) : isError ? (
            <div className="py-8 text-center">
              <p className="text-sm text-destructive">
                {(error as Error)?.message || "Gagal memuat link."}
              </p>
            </div>
          ) : links.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-muted-foreground">Belum ada link donasi.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-col">
                {links.map((link) => (
                  <button
                    key={link.id}
                    type="button"
                    onClick={() => setSelectedLink({ id: link.id, title: link.title })}
                    className="flex items-center justify-between rounded-lg border border-border px-4 py-3.5 text-left transition-[background-color,border-color] duration-200 hover:bg-secondary hover:border-border-strong mb-2 last:mb-0 ring-focus"
                  >
                    <span className="text-[15px] font-semibold text-foreground">{link.title}</span>
                    <span className="text-muted-foreground text-lg">→</span>
                  </button>
                ))}
              </div>

              {/* Infinite scroll sentinel + loading indicator */}
              {hasNextPage && (
                <div ref={sentinelRef} className="mt-4 pt-4 border-t border-border text-center">
                  <div className="inline-block h-4 w-4 animate-spin-slow rounded-full border-2 border-border border-t-primary align-middle" />
                  <span className="ml-2 text-xs text-muted-foreground">Memuat link lain…</span>
                </div>
              )}
            </>
          )}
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

      {/* Action dialog — copy shortlink or navigate */}
      <LinkActionDialog
        open={!!selectedLink}
        onOpenChange={(open) => { if (!open) setSelectedLink(null); }}
        linkId={selectedLink?.id ?? ""}
        linkTitle={selectedLink?.title ?? ""}
        onNavigate={(id) => void navigate(`/l/${id}`)}
      />
    </div>
  );
};

