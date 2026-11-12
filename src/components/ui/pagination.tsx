/** @jsxImportSource react */
import * as React from "react";
import { Slot } from "radix-ui";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";

import { Button, buttonVariants } from "@/ui/components/button";
import { cn } from "@/ui/utils";

const Pagination = ({ className, ...props }: React.ComponentProps<"nav">) => (
  <nav role="navigation" aria-label="Halaman" className={cn("flex", className)} {...props} />
);
Pagination.displayName = "Pagination";

const PaginationContent = React.forwardRef<HTMLUListElement, React.ComponentProps<"ul">>(({ className, ...props }, ref) => (
  <ul ref={ref} className={cn("flex flex-row items-center gap-1", className)} {...props} />
));
PaginationContent.displayName = "PaginationContent";

const PaginationItem = React.forwardRef<HTMLLIElement, React.ComponentProps<"li">>(({ className, ...props }, ref) => (
  <li ref={ref} className={cn("", className)} {...props} />
));
PaginationItem.displayName = "PaginationItem";

type PaginationLinkProps = {
  isActive?: boolean | undefined;
  disabled?: boolean | undefined;
  asChild?: boolean | undefined;
} & Pick<React.ComponentProps<typeof Button>, "size"> &
  React.ComponentProps<"a">;

/** A page link. `disabled` renders it inert (prev on page 1, next on the last page). */
const PaginationLink = ({ className, isActive, disabled, asChild, size = "icon", ...props }: PaginationLinkProps) => {
  const Comp = asChild ? Slot.Root : "a";
  return (
    <Comp
      aria-current={isActive ? "page" : undefined}
      aria-disabled={disabled || undefined}
      className={cn(
        buttonVariants({ variant: isActive ? "default" : "outline", size }),
        "size-8 min-w-8 tabular-nums max-md:size-10 max-md:min-w-10",
        disabled && "pointer-events-none opacity-40",
        className
      )}
      {...props}
    />
  );
};
PaginationLink.displayName = "PaginationLink";

const PaginationPrevious = ({ className, ...props }: React.ComponentProps<typeof PaginationLink>) => (
  <PaginationLink aria-label="Halaman sebelumnya" className={className} {...props}>
    {props.children ?? <ChevronLeft />}
  </PaginationLink>
);
PaginationPrevious.displayName = "PaginationPrevious";

const PaginationNext = ({ className, ...props }: React.ComponentProps<typeof PaginationLink>) => (
  <PaginationLink aria-label="Halaman berikutnya" className={className} {...props}>
    {props.children ?? <ChevronRight />}
  </PaginationLink>
);
PaginationNext.displayName = "PaginationNext";

const PaginationEllipsis = ({ className, ...props }: React.ComponentProps<"span">) => (
  <span aria-hidden className={cn("flex size-8 items-center justify-center text-muted-foreground", className)} {...props}>
    <MoreHorizontal className="size-4" />
    <span className="sr-only">Halaman lainnya</span>
  </span>
);
PaginationEllipsis.displayName = "PaginationEllipsis";

export { Pagination, PaginationContent, PaginationEllipsis, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious };
