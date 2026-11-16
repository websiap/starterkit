/** @jsxImportSource react */
import { Logo } from "@/features/infaqlink/site/components/Logo";

/** Card shown on /l/:id when the short link is unknown or has no target. */
export const LinkGateMessage = ({ message }: { message: string }) => (
  <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-background text-center space-y-4">
    <Logo />
    <div className="bg-card p-8 rounded-lg shadow-card max-w-sm w-full">
      <p className="text-destructive font-medium">{message}</p>
      <a href="/links" className="mt-4 inline-block text-primary underline">
        Lihat daftar link
      </a>
    </div>
  </div>
);
