const BN_TO_ASCII: Record<string, string> = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

function banglaDigitsToAscii(s: string): string {
  return s.replace(/[০-৯]/g, (d) => BN_TO_ASCII[d] ?? d);
}

/**
 * Normalize a Transaction ID:
 *  1. NFKC canonicalization (converts fullwidth lookalike chars e.g. ８Ａ７ -> 8A7)
 *  2. Bangla digit conversion (০-৯ -> 0-9)
 *  3. Strip all whitespace, hyphens, and invisible Unicode bidi/zero-width chars
 *  4. Uppercase so "8a7-xyz 9k2" and "８Ａ７ＸＹＺ９Ｋ２" collide as the exact same TrxID.
 */
export function normalizeTrxId(raw: string): string {
  return banglaDigitsToAscii(raw.normalize("NFKC"))
    .replace(/[\s\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF-]+/g, "")
    .toUpperCase();
}

/** Canonicalize a Bangladesh mobile number (+8801711-223344 or ০১৭১১২২৩৩৪৪ -> 01711223344) */
export function canonicalBdPhone(raw: string): string {
  const digits = banglaDigitsToAscii(raw.normalize("NFKC")).replace(/[\s()-]+/g, "");
  const m = digits.match(/^(?:\+?88)?(01[3-9]\d{8})$/);
  return m ? m[1] : digits;
}

/** Mask a TrxID for public display: 8A7XYZ9K2 -> 8A7***9K2 */
export function maskTrxId(trxId: string | null | undefined): string | null {
  if (!trxId) return null;
  const t = normalizeTrxId(trxId);
  if (!t) return null;
  if (t.length <= 4) return "***" + t.slice(-1);
  if (t.length <= 6) return t.slice(0, 1) + "***" + t.slice(-2);
  return t.slice(0, 3) + "***" + t.slice(-3);
}

export function last4(trxId: string): string {
  return normalizeTrxId(trxId).slice(-4);
}
