/** @jsxImportSource react */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes, useLocation, useParams } from "react-router-dom";
import { Toaster } from "sonner";
import { BrandProvider } from "@/features/infaqlink/site/components/BrandProvider";
import { Gate } from "@/features/infaqlink/site/components/Gate";
import { LinksList } from "@/features/infaqlink/site/components/LinksList";
import { LinkGateMessage } from "@/features/infaqlink/site/components/LinkGateMessage";
import { LoadingSpinner } from "@/features/infaqlink/site/components/LoadingSpinner";
import { NotFound } from "@/features/infaqlink/site/components/NotFound";
import { PageMeta } from "@/features/infaqlink/site/components/PageMeta";
import { StatusView } from "@/features/infaqlink/site/components/StatusView";
import { brandCss, type ResolvedBrand } from "@/features/infaqlink/brand";
import { contentUrl } from "@/features/infaqlink/site/lib/public-navigation";
import "./infaq.css";

interface PublicLink {
  id: string;
  title: string;
  url: string;
}

interface Bootstrap {
  brand: ResolvedBrand;
  gate: { presets: number[]; minAmount: number };
  link?: PublicLink | null;
}

function DonationPage({ data }: { data: Bootstrap }) {
  const { id } = useParams();
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const [link, setLink] = useState<PublicLink | null>(id && data.link?.id === id ? data.link : null);
  const [loading, setLoading] = useState(!!id && data.link?.id !== id);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id || data.link?.id === id) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/links/${encodeURIComponent(id)}`, { signal: controller.signal });
        if (response.status === 404) {
          setLink(null);
          return;
        }
        if (!response.ok) throw new Error("Gagal memuat link. Silakan coba lagi.");
        const result = await response.json() as { id: string; title: string; link: string };
        setLink({ id: result.id, title: result.title, url: result.link });
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Gagal memuat link.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [id, data.link]);

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-secondary" role="status" aria-label="Memuat link"><LoadingSpinner size="lg" /></div>;
  if (error) return <><PageMeta section="Gagal memuat link" /><LinkGateMessage message={error} /></>;
  if (id && !link) return <><PageMeta section="Link tidak ditemukan" /><LinkGateMessage message="Link tidak ditemukan" /></>;
  if (id && !contentUrl(link?.url)) return <><PageMeta section="Link tidak valid" /><LinkGateMessage message="Link tidak valid" /></>;

  return <>
    <PageMeta section={id ? link?.title : undefined} />
    <Gate
      key={`${id ?? "/"}${search}`}
      amounts={data.gate.presets}
      minAmount={data.gate.minAmount}
      targetLink={id ? link?.url : undefined}
      shareUrl={id ? `${window.location.origin}/l/${encodeURIComponent(id)}` : undefined}
      linkId={id}
      linkParam={params.get("link")}
      methodParam={params.get("method")}
      amountParam={params.get("amount")}
    />
  </>;
}

function PublicRoutes({ data }: { data: Bootstrap }) {
  const { pathname } = useLocation();
  return <Routes>
    <Route path="/" element={<DonationPage key={pathname} data={data} />} />
    <Route path="/l/:id" element={<DonationPage key={pathname} data={data} />} />
    <Route path="/links" element={<><PageMeta section="Pilih link donasi" /><LinksList /></>} />
    <Route path="/status/:orderId" element={<StatusPage />} />
    <Route path="*" element={<><PageMeta section="Halaman tidak ditemukan" /><NotFound /></>} />
  </Routes>;
}

function StatusPage() {
  const { orderId } = useParams();
  const { search } = useLocation();
  return <><PageMeta section="Status pembayaran" /><StatusView key={orderId} orderId={orderId!} query={search} /></>;
}

const root = createRoot(document.getElementById("infaq-root")!);
async function mount() {
  const embedded = document.getElementById("infaq-data")?.textContent;
  let data: Bootstrap;
  if (embedded) data = JSON.parse(embedded) as Bootstrap;
  else {
    const response = await fetch("/api/infaq");
    if (!response.ok) throw new Error("Gagal memuat halaman donasi.");
    data = await response.json() as Bootstrap;
  }
  root.render(<BrandProvider brand={data.brand}>
    <style>{brandCss(data.brand)}</style>
    <BrowserRouter><PublicRoutes data={data} /></BrowserRouter>
    <Toaster theme="light" richColors />
  </BrandProvider>);
}
void mount().catch(() => root.render(<main className="min-h-screen flex flex-col items-center justify-center gap-4 bg-secondary px-6 text-center">
  <h1 className="text-xl font-bold">Gagal memuat halaman donasi</h1>
  <p className="text-sm text-muted-foreground">Periksa koneksi internet Anda, lalu coba lagi.</p>
  <button type="button" className="btn-primary px-5 py-2.5" onClick={() => window.location.reload()}>Coba lagi</button>
</main>));
