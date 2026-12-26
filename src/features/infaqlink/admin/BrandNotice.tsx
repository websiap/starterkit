/** @jsxImportSource react */
import { AlertTriangle } from "lucide-react";
import type { BrandTodo } from "@/features/infaqlink/brand";
import { Alert, AlertDescription, AlertTitle } from "@/ui/components/alert";

const TODO: Record<BrandTodo, string> = {
  name: "Nama: masih nama bawaan. Isi nama masjid atau lembaga Anda.",
  homeUrl: "Tautan tujuan: masih mengarah ke situs dakwah.id. Ganti dengan situs Anda, atau kosongkan.",
  donorEmail: "Email untuk Duitku: belum diisi dengan email milik Anda. Email ini dikirim ke Duitku untuk cara bayar selain QRIS.",
};

/** What the admin still has to fill in before sharing the site; nothing once it is done. `linked` adds the way to the form. */
export function BrandNotice({ todo, linked = false }: { todo: BrandTodo[]; linked?: boolean }) {
  if (!todo.length) return null;
  return (
    <Alert className="border-amber-300 bg-amber-50 text-amber-900 print:hidden">
      <AlertTriangle aria-hidden />
      <AlertTitle className="line-clamp-none">Lengkapi dulu sebelum situs dibagikan</AlertTitle>
      <AlertDescription className="text-amber-900">
        <ul className="list-disc space-y-1 pl-4">
          {todo.map((t) => <li key={t}>{TODO[t]}</li>)}
        </ul>
        {linked && <a href="/admin/pengaturan" className="mt-1 font-semibold underline underline-offset-4">Buka Pengaturan Infaq</a>}
      </AlertDescription>
    </Alert>
  );
}
