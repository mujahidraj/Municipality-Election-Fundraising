import { z } from "zod";
import { canonicalBdPhone, normalizeTrxId } from "./mask";

/** NFC canonicalize & strip control characters + Unicode bidi/zero-width spoofing chars */
function cleanInline(s: string): string {
  return s
    .normalize("NFC")
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function cleanMultiline(s: string): string {
  return s
    .normalize("NFC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();
}

const FAKE_TRX_PATTERNS = new Set([
  "123456",
  "1234567",
  "12345678",
  "123456789",
  "1234567890",
  "ABCDEF",
  "ABCDEFG",
  "ABCDEFGH",
  "TEST123",
  "TEST1234",
]);

function isPlausibleTrxId(normalized: string): boolean {
  if (!/^[A-Z0-9]{6,32}$/.test(normalized)) return false;
  // Reject repeated single character (e.g. 00000000, AAAAAAAA)
  if (/^([A-Z0-9])\1{5,}$/.test(normalized)) return false;
  if (FAKE_TRX_PATTERNS.has(normalized)) return false;
  return true;
}

const strictSafeAmount = z
  .union([
    z.number(),
    z
      .string()
      .trim()
      .regex(/^\d{1,8}$/, { message: "amountInvalid" })
      .transform((v) => Number(v)),
  ])
  .refine((n) => typeof n === "number" && Number.isSafeInteger(n), { message: "amountInvalid" })
  .refine((n) => n >= 1, { message: "amountInvalid" })
  .refine((n) => n <= 10_000_000, { message: "amountTooLarge" });

/**
 * Validation error messages are translation KEYS (see i18n `errors`),
 * so the client can display them in the active language.
 */
export const contributionSchema = z
  .object({
    paymentMethod: z.enum(["BKASH", "NAGAD", "BANK"], { message: "method" }),
    senderAccount: z
      .string()
      .transform(cleanInline)
      .pipe(z.string().min(1, { message: "senderRequired" }).max(40, { message: "senderInvalid" })),
    trxId: z
      .string()
      .transform(normalizeTrxId)
      .refine(isPlausibleTrxId, { message: "trxInvalid" }),
    amount: strictSafeAmount,
    donorName: z
      .string()
      .transform(cleanInline)
      .pipe(
        z
          .string()
          .min(2, { message: "nameRequired" })
          .max(80, { message: "nameRequired" })
          .refine((s) => !/[<>]/.test(s), { message: "nameRequired" }),
      ),
    donorEmail: z
      .string()
      .transform((s) => cleanInline(s).toLowerCase())
      .pipe(z.string().max(120).email({ message: "emailInvalid" }).or(z.literal("")))
      .optional()
      .default(""),
    isAnonymous: z.boolean().default(false),
    // anti-spam
    website: z.string().max(200).optional(), // honeypot — must be empty
    formToken: z.string().max(200).optional(), // HMAC-signed render timestamp token
  })
  .superRefine((v, ctx) => {
    if (v.paymentMethod === "BKASH" || v.paymentMethod === "NAGAD") {
      const canonical = canonicalBdPhone(v.senderAccount);
      if (!/^01[3-9]\d{8}$/.test(canonical)) {
        ctx.addIssue({ code: "custom", path: ["senderAccount"], message: "mobileInvalid" });
      }
    } else if (v.paymentMethod === "BANK") {
      if (!/^[A-Za-z0-9\s.\-/()]{4,40}$/.test(v.senderAccount)) {
        ctx.addIssue({ code: "custom", path: ["senderAccount"], message: "senderInvalid" });
      }
    }
  });

export type ContributionInput = z.infer<typeof contributionSchema>;

export const cashSchema = z.object({
  donorName: z
    .string()
    .transform(cleanInline)
    .pipe(z.string().min(2).max(80).refine((s) => !/[<>]/.test(s), "Invalid characters")),
  amount: strictSafeAmount,
  isAnonymous: z.boolean().default(false),
  donorEmail: z
    .string()
    .transform((s) => cleanInline(s).toLowerCase())
    .pipe(z.string().max(120).email().or(z.literal("")))
    .optional()
    .default(""),
  note: z
    .string()
    .transform(cleanMultiline)
    .pipe(z.string().max(500).refine((s) => !/[<>]/.test(s), "Invalid characters"))
    .optional()
    .default(""),
});

export const cuidParamSchema = z
  .string()
  .trim()
  .min(10)
  .max(40)
  .regex(/^[a-z0-9_-]+$/i, "Invalid ID");

function isSafeSupabaseMediaUrl(raw: string): boolean {
  const configured = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (configured) {
    const prefix = `${configured.replace(/\/$/, "")}/storage/v1/object/public/campaign-media/`;
    if (!raw.startsWith(prefix)) return false;
  }
  return /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/campaign-media\/[A-Za-z0-9/_.-]+$/.test(
    raw,
  );
}

const optSafeText = (max: number, multiline = false) =>
  z
    .string()
    .transform((s) => (multiline ? cleanMultiline(s) : cleanInline(s)))
    .refine((s) => s.length <= max && !/[<>]/.test(s), "Invalid characters")
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

const optBdMobileSetting = z
  .string()
  .transform(cleanInline)
  .refine((v) => v === "" || /^(?:\+?88)?01[3-9]\d{2}-?\d{6}$/.test(v.replace(/\s+/g, "")), {
    message: "Invalid Bangladesh mobile number (01XXXXXXXXX)",
  })
  .transform((v) => {
    if (!v) return null;
    const c = canonicalBdPhone(v);
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  })
  .nullable()
  .optional();

const optAccountType = z
  .enum(["", "Personal", "Merchant", "Agent"])
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional();

export const settingsSchema = z.object({
  candidateNameBn: z
    .string()
    .transform(cleanInline)
    .pipe(z.string().min(1).max(120).refine((s) => !/[<>]/.test(s))),
  candidateNameEn: z
    .string()
    .transform(cleanInline)
    .pipe(z.string().min(1).max(120).refine((s) => !/[<>]/.test(s))),
  designationBn: z
    .string()
    .transform(cleanInline)
    .pipe(z.string().min(1).max(120).refine((s) => !/[<>]/.test(s))),
  designationEn: z
    .string()
    .transform(cleanInline)
    .pipe(z.string().min(1).max(120).refine((s) => !/[<>]/.test(s))),
  municipalityBn: z
    .string()
    .transform(cleanInline)
    .pipe(z.string().min(1).max(120).refine((s) => !/[<>]/.test(s))),
  municipalityEn: z
    .string()
    .transform(cleanInline)
    .pipe(z.string().min(1).max(120).refine((s) => !/[<>]/.test(s))),
  candidatePhotoUrl: z
    .string()
    .transform(cleanInline)
    .refine((v) => v === "" || (v.length <= 500 && isSafeSupabaseMediaUrl(v)), {
      message: "Photo must be uploaded to the campaign Supabase Storage bucket",
    })
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  targetAmount: z
    .union([
      z.literal(""),
      z.null(),
      z.number().int().min(0).max(1_000_000_000),
      z
        .string()
        .trim()
        .regex(/^\d{1,10}$/)
        .transform((v) => Number(v))
        .refine((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000_000),
    ])
    .transform((v) => (v === "" || v === null ? null : v))
    .optional(),
  showTarget: z.boolean().default(false),
  bkashNumber: optBdMobileSetting,
  bkashType: optAccountType,
  nagadNumber: optBdMobileSetting,
  nagadType: optAccountType,
  bankDetailsBn: optSafeText(1000, true),
  bankDetailsEn: optSafeText(1000, true),
});
