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
import { brandCss, type PublicBrand } from "@/features/infaqlink/brand";
import type { GateTarget } from "@/features/infaqlink/targets";
import { contentUrl } from "@/features/infaqlink/site/lib/public-navigation";
import "./infaq.css";

interface Bootstrap {
  brand: PublicBrand;
  gate: { presets: number[]; minAmount: number };
  /** Where the gate this document was opened on leads, and what it was opened with. Absent on the other pages. */
  target?: GateTarget;
  from?: { linkId: string | null; link: string | null };
}

function DonationPage({ data }: { data: Bootstrap }) {
  const { id } = useParams();
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const linkId = id ?? null;
  const linkParam = id ? null : params.get("link");
  // The server decides where a link leads: known for the page as it was opened, asked again after moving around in it.
  const [target, setTarget] = useState<GateTarget | null>(
    data.target && data.from?.linkId === linkId && data.from.link === linkParam ? data.target : null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (target) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const query = new URLSearchParams(linkId !== null ? { id: linkId } : linkParam !== null ? { link: linkParam } : {});
        const response = await fetch(`/api/infaq?${query}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Gagal memuat link. Silakan coba lagi.");
        setTarget((await response.json() as { target: GateTarget }).target);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Gagal memuat link.");
      }
    })();
    return () => controller.abort();
  }, [target, linkId, linkParam]);

  if (error) return <><PageMeta section="Gagal memuat link" /><LinkGateMessage message={error} /></>;
  if (!target) return <div className="min-h-screen flex items-center justify-center bg-secondary" role="status" aria-label="Memuat link"><LoadingSpinner size="lg" /></div>;
  if (target.state === "closed") return <><PageMeta section="Materi sudah ditutup" /><LinkGateMessage message="Materi ini sudah ditutup">Pengelola menutup tautan ini, jadi materinya tidak bisa dibuka dan infaq lewat tautan ini tidak diterima. Jika Anda sudah berinfaq sebelumnya, buka lagi halaman status pembayaran Anda.</LinkGateMessage></>;
  if (target.state === "missing") return <><PageMeta section="Link tidak ditemukan" /><LinkGateMessage message="Link tidak ditemukan" /></>;
  if (target.link && !contentUrl(target.url)) return <><PageMeta section="Link tidak valid" /><LinkGateMessage message="Link tidak valid" /></>;

  return <>
    <PageMeta section={target.link?.title} />
    <Gate
      amounts={data.gate.presets}
      minAmount={data.gate.minAmount}
      targetLink={contentUrl(target.url, "/links")}
      shareUrl={id ? `${window.location.origin}/l/${encodeURIComponent(id)}` : undefined}
      linkId={id}
      linkParam={target.param}
      methodParam={params.get("method")}
      amountParam={params.get("amount")}
    />
  </>;
}

function PublicRoutes({ data }: { data: Bootstrap }) {
  const { pathname, search } = useLocation();
  const gateKey = pathname + search;
  return <Routes>
    <Route path="/" element={<DonationPage key={gateKey} data={data} />} />
    <Route path="/l/:id" element={<DonationPage key={gateKey} data={data} />} />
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
