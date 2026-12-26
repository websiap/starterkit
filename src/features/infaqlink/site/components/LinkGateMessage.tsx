/** @jsxImportSource react */
import { Logo } from "@/features/infaqlink/site/components/Logo";

/** Card shown on /l/:id when the short link is unknown, archived, or has no target. */
export const LinkGateMessage = ({ message, children }: { message: string; children?: string }) => (
  <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-background text-center space-y-4">
    <Logo />
    <div className="bg-card p-8 rounded-lg shadow-card max-w-sm w-full">
      <h1 className={children ? "text-lg font-bold text-foreground" : "text-destructive font-medium"}>{message}</h1>
      {children && <p className="mt-2 text-sm text-muted-foreground">{children}</p>}
      <a href="/links" className="mt-4 inline-block text-primary underline">
        Lihat daftar link
      </a>
    </div>
  </div>
);
