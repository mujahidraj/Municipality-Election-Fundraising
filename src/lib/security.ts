import "server-only";
import crypto from "crypto";
import type { NextRequest } from "next/server";
import { prisma } from "./prisma";

/**
 * Strip ASCII control characters (except \n where multiline is allowed),
 * NFC-canonicalize, and remove Unicode bidirectional override / zero-width spoofing chars.
 */
export function sanitizeText(raw: string, allowNewlines = false): string {
  const withoutBidiAndZeroWidth = raw
    .normalize("NFC")
    .replace(
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g,
      "",
    );
  if (allowNewlines) {
    return withoutBidiAndZeroWidth.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  }
  return withoutBidiAndZeroWidth.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
}

/** Neutralize CSV / Excel / LibreOffice formula & DDE injection (=, +, -, @, tab, CR, pipe) */
export function sanitizeSpreadsheetCell(v: string | number | null | undefined): string | number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (v == null) return "";
  const clean = sanitizeText(String(v), true);
  if (/^[=+\-@|\t\r]/.test(clean)) {
    return "'" + clean;
  }
  return clean;
}

function configuredSiteHost(): string | null {
  const raw = process.env.NEXT_PUBLIC_SITE_URL;
  if (!raw) return null;
  try {
    return new URL(raw).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Strict CSRF / Same-Origin verification hardened against X-Forwarded-Host poisoning.
 */
export function verifySameOrigin(req: NextRequest): boolean {
  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }

  const directHost = (req.headers.get("host") || "").split(",")[0].trim().toLowerCase();
  if (!directHost) return false;

  const canonicalHost = configuredSiteHost();
  const xfh = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();

  if (xfh && xfh !== directHost && xfh !== canonicalHost) {
    return false;
  }

  const allowedHosts = new Set<string>([directHost]);
  if (canonicalHost && process.env.NODE_ENV === "production") {
    allowedHosts.add(canonicalHost);
  }

  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const u = new URL(origin);
      return allowedHosts.has(u.host.toLowerCase());
    } catch {
      return false;
    }
  }

  const referer = req.headers.get("referer");
  if (referer) {
    try {
      const u = new URL(referer);
      return allowedHosts.has(u.host.toLowerCase());
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * NIST SP 800-108 / RFC 5869 HKDF-SHA256 domain-separated cryptographic key derivation.
 * Ensures form tokens, receipt codes, payment seals, and audit chains never share raw keys.
 */
function masterHmacMaterial(): string {
  const secret = process.env.APP_HMAC_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (!secret || secret.length < 24) {
    throw new Error("Missing or weak APP_HMAC_SECRET / SUPABASE_SECRET_KEY");
  }
  return secret;
}

const subkeyCache = new Map<string, Buffer>();

export function deriveDomainKey(purpose: string): Buffer {
  const hit = subkeyCache.get(purpose);
  if (hit) return hit;
  const derived = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(masterHmacMaterial(), "utf8"),
      Buffer.from("transparent-election-fund-hkdf-salt-v1", "utf8"),
      Buffer.from(purpose, "utf8"),
      32,
    ),
  );
  subkeyCache.set(purpose, derived);
  return derived;
}

/**
 * Cryptographic Payment Account Integrity Seal:
 * Detects if anyone alters bKash, Nagad, or Bank details directly in PostgreSQL / Supabase Studio
 * without going through password-authenticated `/admin/settings` with the app's `APP_HMAC_SECRET`.
 */
export type SealablePaymentFields = {
  bkashNumber: string | null;
  bkashType: string | null;
  nagadNumber: string | null;
  nagadType: string | null;
  bankDetailsBn: string | null;
  bankDetailsEn: string | null;
};

export function computePaymentAccountsSeal(fields: SealablePaymentFields): string {
  const canonical = JSON.stringify([
    fields.bkashNumber ?? "",
    fields.bkashType ?? "",
    fields.nagadNumber ?? "",
    fields.nagadType ?? "",
    fields.bankDetailsBn ?? "",
    fields.bankDetailsEn ?? "",
  ]);
  return crypto
    .createHmac("sha256", deriveDomainKey("payment-accounts-seal:v1"))
    .update(canonical)
    .digest("hex");
}

export function verifyPaymentAccountsSeal(
  fields: SealablePaymentFields,
  storedSeal: string | null | undefined,
): boolean {
  if (!storedSeal || !/^[a-f0-9]{64}$/.test(storedSeal)) return false;
  const expected = computePaymentAccountsSeal(fields);
  const a = Buffer.from(storedSeal, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Cryptographic AuditLog Hash Chain (`prevHash` -> `entryHash`)
 * Detects if even a PostgreSQL superuser deletes, reorders, or edits any AuditLog row.
 */
export function computeAuditEntryHash(input: {
  prevHash: string;
  id: string;
  actor: string;
  action: string;
  targetId: string | null;
  ip: string | null;
  canonicalDetails: string;
  createdAtIso: string;
}): string {
  const payload = [
    input.prevHash,
    input.id,
    input.actor,
    input.action,
    input.targetId ?? "",
    input.ip ?? "",
    input.canonicalDetails,
    input.createdAtIso,
  ].join("|");
  return crypto
    .createHmac("sha256", deriveDomainKey("audit-hash-chain:v1"))
    .update(payload)
    .digest("hex");
}

/**
 * Create an HMAC-SHA256 signed single-use form render token (`timestamp.nonce.signature`).
 */
export function createFormToken(now = Date.now()): string {
  const nonce = crypto.randomBytes(12).toString("hex");
  const payload = `${now}.${nonce}`;
  const sig = crypto
    .createHmac("sha256", deriveDomainKey("form-token:v1"))
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function verifyFormToken(
  token: string | undefined | null,
  minAgeMs = 2500,
  maxAgeMs = 2 * 60 * 60 * 1000,
): { valid: boolean; tooFast?: boolean; nonce?: string; expiresAt?: Date } {
  if (!token || typeof token !== "string") return { valid: false };
  const parts = token.split(".");
  if (parts.length !== 3) return { valid: false };
  const [tsStr, nonce, sig] = parts;
  if (!/^\d{10,15}$/.test(tsStr) || !/^[a-f0-9]{16,32}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(sig)) {
    return { valid: false };
  }
  const expected = crypto
    .createHmac("sha256", deriveDomainKey("form-token:v1"))
    .update(`${tsStr}.${nonce}`)
    .digest("hex");

  const a = Buffer.from(sig, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false };
  }

  const issuedAt = Number(tsStr);
  const age = Date.now() - issuedAt;
  if (age < 0 || age > maxAgeMs) return { valid: false };
  if (age < minAgeMs) return { valid: true, tooFast: true };
  return {
    valid: true,
    tooFast: false,
    nonce,
    expiresAt: new Date(issuedAt + maxAgeMs + 60_000),
  };
}

/**
 * Verify HMAC signature, enforce minimum human fill time, AND atomically consume the nonce
 * in PostgreSQL so a captured formToken can NEVER be replayed across requests or instances.
 */
export async function consumeFormTokenOnce(
  token: string | undefined | null,
  minAgeMs = 2500,
  maxAgeMs = 2 * 60 * 60 * 1000,
): Promise<{ valid: boolean; tooFast?: boolean; replayed?: boolean }> {
  const check = verifyFormToken(token, minAgeMs, maxAgeMs);
  if (!check.valid || check.tooFast || !check.nonce || !check.expiresAt) {
    return check;
  }

  try {
    if (Math.random() < 0.05) {
      await prisma.$executeRaw`DELETE FROM "UsedFormNonce" WHERE "expiresAt" < NOW()`;
    }
    const inserted = await prisma.$executeRaw`
      INSERT INTO "UsedFormNonce" ("nonce", "expiresAt")
      VALUES (${check.nonce}, ${check.expiresAt})
      ON CONFLICT ("nonce") DO NOTHING
    `;
    if (inserted !== 1) {
      return { valid: false, replayed: true };
    }
    return { valid: true, tooFast: false };
  } catch (e) {
    console.error("[security] nonce consume error", e);
    return { valid: false };
  }
}

/**
 * Cryptographic tamper-evident receipt authentication code (`VR-XXXXX-XXXXX`).
 */
export function computeReceiptAuthCode(input: {
  id: string;
  amount: number;
  paymentMethod: string;
  trxId: string | null;
  verifiedAt: Date | string | null;
}): string {
  const iso = input.verifiedAt
    ? (typeof input.verifiedAt === "string" ? new Date(input.verifiedAt) : input.verifiedAt).toISOString()
    : "";
  const canonical = `receipt:v1|${input.id}|${input.amount}|${input.paymentMethod}|${input.trxId ?? "CASH"}|${iso}`;
  const hex = crypto
    .createHmac("sha256", deriveDomainKey("receipt-auth:v1"))
    .update(canonical)
    .digest("hex")
    .toUpperCase();
  return `VR-${hex.slice(0, 5)}-${hex.slice(5, 10)}`;
}

/**
 * Safely read and parse JSON request body with strict Content-Type, byte-length bound,
 * and prototype-pollution key rejection.
 */
export async function readBoundedJson(
  req: NextRequest,
  maxBytes = 8192,
): Promise<{ ok: true; data: unknown } | { ok: false; status: number }> {
  const ct = req.headers.get("content-type") || "";
  if (!ct.toLowerCase().includes("application/json")) {
    return { ok: false, status: 415 };
  }
  const cl = Number(req.headers.get("content-length") || "0");
  if (cl > maxBytes) {
    return { ok: false, status: 413 };
  }
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > maxBytes) {
      return { ok: false, status: 413 };
    }
    const parsed = JSON.parse(raw, (key, value) => {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        return undefined;
      }
      return value;
    });
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400 };
  }
}

const MIN_IMG_DIM = 32;
const MAX_IMG_DIM = 4096;
const MAX_IMG_PIXELS = 9_000_000;

function parseImageDimensions(
  buf: Uint8Array,
  ext: "jpg" | "png" | "webp",
): { width: number; height: number } | null {
  const b = Buffer.from(buf);
  if (ext === "png") {
    if (b.length < 24 || b.toString("ascii", 12, 16) !== "IHDR") return null;
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }

  if (ext === "webp") {
    if (b.length < 30) return null;
    const chunk = b.toString("ascii", 12, 16);
    if (chunk === "VP8 ") {
      if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
      return {
        width: b.readUInt16LE(26) & 0x3fff,
        height: b.readUInt16LE(28) & 0x3fff,
      };
    }
    if (chunk === "VP8L") {
      if (b[20] !== 0x2f) return null;
      const bits = b.readUInt32LE(21);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    if (chunk === "VP8X") {
      const width = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
      const height = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
      return { width, height };
    }
    return null;
  }

  if (ext === "jpg") {
    let offset = 2;
    while (offset + 9 < b.length) {
      if (b[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = b[offset + 1];
      if (marker === 0xff) {
        offset++;
        continue;
      }
      if (
        marker === 0xd8 ||
        marker === 0xd9 ||
        (marker >= 0xd0 && marker <= 0xd7) ||
        marker === 0x01
      ) {
        offset += 2;
        continue;
      }
      const segLen = b.readUInt16BE(offset + 2);
      if (segLen < 2 || offset + 2 + segLen > b.length) return null;

      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 9 >= b.length) return null;
        const height = b.readUInt16BE(offset + 5);
        const width = b.readUInt16BE(offset + 7);
        return { width, height };
      }
      offset += 2 + segLen;
    }
  }
  return null;
}

export function validateImageBuffer(
  buf: Uint8Array,
): { mime: string; ext: "jpg" | "png" | "webp"; width: number; height: number } | null {
  const headAscii = Buffer.from(buf.subarray(0, Math.min(buf.length, 4096)))
    .toString("latin1")
    .toLowerCase();
  if (
    headAscii.includes("<script") ||
    headAscii.includes("<svg") ||
    headAscii.includes("<!doctype html") ||
    headAscii.includes("<?php")
  ) {
    return null;
  }

  let detected: { mime: string; ext: "jpg" | "png" | "webp" } | null = null;
  if (buf.length >= 16 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    detected = { mime: "image/jpeg", ext: "jpg" };
  } else if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    detected = { mime: "image/png", ext: "png" };
  } else if (
    buf.length >= 30 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    detected = { mime: "image/webp", ext: "webp" };
  }
  if (!detected) return null;

  const dims = parseImageDimensions(buf, detected.ext);
  if (!dims) return null;
  if (
    dims.width < MIN_IMG_DIM ||
    dims.height < MIN_IMG_DIM ||
    dims.width > MAX_IMG_DIM ||
    dims.height > MAX_IMG_DIM ||
    dims.width * dims.height > MAX_IMG_PIXELS
  ) {
    return null;
  }

  return { ...detected, ...dims };
}
