/** @jsxImportSource react */

import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { type ReactNode, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Input } from "@/ui/components/input";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/features/infaqlink/site/components/ui/pagination";
import { TableHead } from "@/ui/components/table";
import { cn } from "@/ui/utils";
import { num } from "@/features/infaqlink/format";

/** Bordered box around a list table, so every admin table has the same frame. */
export function TableFrame({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("overflow-hidden rounded-lg border bg-card", className)}>{children}</div>;
}

/** 1 … 4 5 [6] 7 8 … 20 */
export function pageList(page: number, pages: number): (number | "…")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: (number | "…")[] = [1];
  const lo = Math.max(2, page - 1);
  const hi = Math.min(pages - 1, page + 1);
  if (lo > 2) out.push("…");
  for (let i = lo; i <= hi; i++) out.push(i);
  if (hi < pages - 1) out.push("…");
  out.push(pages);
  return out;
}

/**
 * "1–50 dari 1.637" plus page links. Pages are real links on `path?query&hal=n`,
 * so they work with middle-click and are prefetched by the router.
 */
export function TablePager({ page, total, pageSize, path, query = "" }: { page: number; total: number; pageSize: number; path: string; query?: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const params = new URLSearchParams(query);
    if (p > 1) params.set("hal", String(p));
    else params.delete("hal");
    const s = params.toString();
    return `${path}${s ? `?${s}` : ""}`;
  };
  const link = (p: number, children: ReactNode, props: { isActive?: boolean; disabled?: boolean; className?: string; label?: string }) => (
    <PaginationLink asChild isActive={props.isActive} disabled={props.disabled} className={props.className} aria-label={props.label}>
      <Link to={href(p) as never}>
        {children}
      </Link>
    </PaginationLink>
  );

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <span className="tabular-nums">
        {total === 0 ? "0" : `${num((page - 1) * pageSize + 1)}–${num(Math.min(page * pageSize, total))}`} dari {num(total)}
      </span>
      {pages > 1 && (
        <Pagination className="ml-auto">
          <PaginationContent>
            <PaginationItem>
              {page > 1 ? link(page - 1, <ChevronLeft />, { label: "Halaman sebelumnya" }) : <PaginationPrevious disabled />}
            </PaginationItem>
            {pageList(page, pages).map((p, i) => (
              <PaginationItem key={p === "…" ? `e${i}` : p} className={p === page ? undefined : "max-sm:hidden"}>
                {p === "…" ? <PaginationEllipsis /> : link(p, p, { isActive: p === page })}
              </PaginationItem>
            ))}
            <PaginationItem>
              {page < pages ? link(page + 1, <ChevronRight />, { label: "Halaman berikutnya" }) : <PaginationNext disabled />}
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </div>
  );
}

/** Column header that sorts on click; the active column shows its direction. */
export function SortableHead({
  label,
  active,
  dir,
  onSort,
  align,
  className,
}: {
  label: string;
  active: boolean;
  dir: "asc" | "desc";
  onSort: () => void;
  align?: "right";
  className?: string;
}) {
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead className={cn(align === "right" && "text-right", className)} aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={onSort}
        className={cn("-mx-1 inline-flex items-center gap-1 rounded px-1 uppercase hover:text-foreground focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-none", active && "text-foreground")}
      >
        {label}
        <Icon className={cn("size-3.5", !active && "opacity-40")} aria-hidden />
      </button>
    </TableHead>
  );
}

/** Underlined tab row with counts, used above list tables. */
export function ListTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  children,
}: {
  label: string;
  tabs: { value: T; label: string; count: number }[];
  value: T;
  onChange: (v: T) => void;
  /** Right-hand content on the same row, e.g. a search box. */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2 border-b">
      <div role="tablist" aria-label={label} className="-mx-1 flex max-w-full gap-1 overflow-x-auto px-1">
        {tabs.map((t) => (
          <button
            key={t.value || "all"}
            type="button"
            role="tab"
            aria-selected={t.value === value}
            onClick={() => onChange(t.value)}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-2.5 py-2 text-sm font-semibold whitespace-nowrap max-md:min-h-11",
              t.value === value ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label} <span className="ml-0.5 text-xs font-medium text-muted-foreground tabular-nums">{num(t.count)}</span>
          </button>
        ))}
      </div>
      {children && <div className="mb-2 w-full sm:w-auto">{children}</div>}
    </div>
  );
}

/** Search box that submits on Enter. */
export function SearchBox({ id, label, placeholder, value, onSearch, className }: { id: string; label: string; placeholder: string; value: string; onSearch: (q: string) => void; className?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <form
      role="search"
      className={cn("w-full sm:w-64", className)}
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(text.trim());
      }}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input id={id} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className="h-9 pl-8 max-md:h-11" />
      </div>
    </form>
  );
}
