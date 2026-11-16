/** @jsxImportSource react */
interface DonationCardProps {
  amount: number;
  selected: boolean;
  onClick: () => void;
}

const formatRupiah = (amount: number): string => {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
};

/**
 * Compact donation card for the 2×2 grid layout (Variant C).
 * Minimal: small label + bold value, centered. No icon, no radio dot.
 * Selected state = 2px Dakwah Blue border + soft shadow.
 */
export const DonationCard = ({ amount, selected, onClick }: DonationCardProps) => {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`rounded-lg border bg-card p-3.5 text-center transition-[border-color,box-shadow] duration-200 cursor-pointer ${
        selected
          ? "border-2 border-primary shadow-soft"
          : "border border-border hover:border-border-strong"
      }`}
    >
      <span className="block text-[10px] text-muted-foreground mb-0.5">
        Infaq
      </span>
      <span className="block text-base font-bold text-foreground">
        {formatRupiah(amount)}
      </span>
    </button>
  );
};
