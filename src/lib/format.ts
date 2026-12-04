import type { Lang } from "@/i18n";

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

export function toBnDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

export function localizeDigits(input: string | number, lang: Lang): string {
  return lang === "bn" ? toBnDigits(input) : String(input);
}

/** Group digits in South-Asian style (12,34,567) */
export function formatNumber(n: number, lang: Lang): string {
  const s = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n);
  return localizeDigits(s, lang);
}

export function formatBDT(n: number, lang: Lang): string {
  return `৳ ${formatNumber(n, lang)}`;
}

const TZ = "Asia/Dhaka";

export function formatDateTime(d: Date | string | null | undefined, lang: Lang): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  const s = new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return lang === "bn" ? toBnDigits(s) : s;
}

export function methodLabel(m: string, lang: Lang): string {
  const map: Record<string, [string, string]> = {
    BKASH: ["বিকাশ", "bKash"],
    NAGAD: ["নগদ", "Nagad"],
    BANK: ["ব্যাংক", "Bank"],
    CASH: ["নগদ অর্থ", "Cash"],
  };
  const v = map[m];
  if (!v) return m;
  return lang === "bn" ? v[0] : v[1];
}
