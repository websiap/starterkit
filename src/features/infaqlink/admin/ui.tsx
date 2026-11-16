/** @jsxImportSource react */
import type { ReactNode } from "react";
import { Badge } from "./Badge";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/ui/components/card";
import { cn } from "@/ui/utils";
import { FLOW_LABEL, STATUS_LABEL } from "@/features/infaqlink/format";

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-bold tracking-tight md:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>}
    </div>
  );
}

/** Standard page padding inside the shell. */
export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto grid w-full max-w-[1400px] gap-4 px-4 py-4 md:px-5 md:py-5", className)}>{children}</div>;
}

/** shadcn Card with a title row (and optional action on the right). `flush` drops the content padding, for edge-to-edge tables. */
export function SectionCard({
  title,
  action,
  children,
  className,
  flush,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <Card className={cn(flush && "pb-0", className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent className={cn(flush && "border-t px-0")}>{children}</CardContent>
    </Card>
  );
}

const STATUS_VARIANT = { paid: "success", pending: "warning", expired: "muted", failed: "destructive", cancelled: "outline" } as const;

export function StatusBadge({ status }: { status: string }) {
  return <Badge variant={STATUS_VARIANT[status as keyof typeof STATUS_VARIANT] ?? "muted"}>{STATUS_LABEL[status] ?? status}</Badge>;
}

export function FlowBadge({ flow }: { flow: string }) {
  return <Badge variant={flow === "qris" ? "default" : "muted"}>{FLOW_LABEL[flow] ?? flow}</Badge>;
}

export function Empty({ title, children, className }: { title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("grid justify-items-center gap-1 px-4 py-12 text-center", className)}>
      <p className="font-semibold">{title}</p>
      {children && <p className="max-w-sm text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}

export function Kpi({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "default" | "warn" }) {
  return (
    <Card className={cn("gap-0.5 px-4 py-3", tone === "warn" && "border-amber-300 bg-amber-50")}>
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <span className="text-xl font-extrabold tracking-tight tabular-nums md:text-2xl">{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </Card>
  );
}

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Horizontal bar used in split/distribution cards. */
export function Meter({ label, value, max, right, color }: { label: ReactNode; value: number; max: number; right: ReactNode; color?: string | undefined }) {
  const w = max > 0 ? Math.max((value / max) * 100, value > 0 ? 1 : 0) : 0;
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)_auto] items-center gap-2 text-sm">
      <span className="truncate">{label}</span>
      <span className="h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span className="block h-full rounded-full" style={{ width: `${w}%`, background: color ?? "var(--primary)" }} />
      </span>
      <span className="text-right text-xs tabular-nums text-muted-foreground">{right}</span>
    </div>
  );
}
