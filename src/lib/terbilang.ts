const spellInIndonesian = (value: number): string => {
  const angka = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];

  if (value < 12) return angka[value] || "";
  if (value < 20) return `${spellInIndonesian(value - 10)} belas`;
  if (value < 100) {
    const tens = Math.floor(value / 10);
    const rest = value % 10;
    return `${spellInIndonesian(tens)} puluh${rest ? ` ${spellInIndonesian(rest)}` : ""}`;
  }
  if (value < 200) return `seratus${value > 100 ? ` ${spellInIndonesian(value - 100)}` : ""}`;
  if (value < 1000) {
    const hundreds = Math.floor(value / 100);
    const rest = value % 100;
    return `${spellInIndonesian(hundreds)} ratus${rest ? ` ${spellInIndonesian(rest)}` : ""}`;
  }
  if (value < 2000) return `seribu${value > 1000 ? ` ${spellInIndonesian(value - 1000)}` : ""}`;
  if (value < 1_000_000) {
    const thousands = Math.floor(value / 1000);
    const rest = value % 1000;
    return `${spellInIndonesian(thousands)} ribu${rest ? ` ${spellInIndonesian(rest)}` : ""}`;
  }
  if (value < 1_000_000_000) {
    const millions = Math.floor(value / 1_000_000);
    const rest = value % 1_000_000;
    return `${spellInIndonesian(millions)} juta${rest ? ` ${spellInIndonesian(rest)}` : ""}`;
  }
  if (value < 1_000_000_000_000) {
    const billions = Math.floor(value / 1_000_000_000);
    const rest = value % 1_000_000_000;
    return `${spellInIndonesian(billions)} miliar${rest ? ` ${spellInIndonesian(rest)}` : ""}`;
  }

  const trillions = Math.floor(value / 1_000_000_000_000);
  const rest = value % 1_000_000_000_000;
  return `${spellInIndonesian(trillions)} triliun${rest ? ` ${spellInIndonesian(rest)}` : ""}`;
};

export const toTerbilangRupiah = (amount: number): string => {
  const safeAmount = Math.floor(Math.max(0, amount));
  if (safeAmount <= 0) return "";

  const words = spellInIndonesian(safeAmount).replace(/\s+/g, " ").trim();
  const capitalized = words.charAt(0).toUpperCase() + words.slice(1);

  return `${capitalized} rupiah`;
};
