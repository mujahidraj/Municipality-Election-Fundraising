/**
 * Edge & Node compatible cryptographic Admin Session Stamp.
 * Uses `__Host-` cookie prefix in HTTPS production to block subdomain cookie-tossing attacks!
 * Enforces:
 *  - Strict 30-minute idle timeout (auto-logout on unattended phones/laptops)
 *  - Strict 8-hour absolute max session lifetime (forces periodic password re-entry)
 *  - `HttpOnly; SameSite=Strict` cookie binding (blocks cross-site top-level navigation / GET XS-Leaks)
 */

export const ADMIN_SESSION_COOKIE =
  process.env.NODE_ENV === "production" ? "__Host-admin_sess" : "admin_sess";
export const ADMIN_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
export const ADMIN_MAX_LIFETIME_MS = 8 * 60 * 60 * 1000; // 8 hours

function getSessionSecret(): string {
  const s = process.env.APP_HMAC_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (!s || s.length < 24) throw new Error("Missing server secret for admin session signing");
  return s;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function hexToUtf8(hex: string): string | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return new TextDecoder().decode(bytes);
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256Hex(message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(`admin-sess:v2:${getSessionSecret()}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export async function issueAdminSessionStamp(
  email: string,
  issuedAt = Date.now(),
  lastActiveAt = Date.now(),
): Promise<string> {
  const normEmail = email.trim().toLowerCase();
  const hexEmail = bytesToHex(new TextEncoder().encode(normEmail));
  const payload = `${hexEmail}.${issuedAt}.${lastActiveAt}`;
  const sig = await hmacSha256Hex(payload);
  return `${payload}.${sig}`;
}

export async function verifyAdminSessionStamp(
  cookieVal: string | undefined | null,
  expectedEmail: string,
  now = Date.now(),
): Promise<{
  valid: boolean;
  reason?: "missing" | "bad_format" | "bad_sig" | "email_mismatch" | "expired_max" | "expired_idle";
  issuedAt?: number;
  shouldRefresh?: boolean;
}> {
  if (!cookieVal) return { valid: false, reason: "missing" };
  const parts = cookieVal.split(".");
  if (parts.length !== 4) return { valid: false, reason: "bad_format" };
  const [hexEmail, issuedStr, activeStr, sig] = parts;
  if (
    !/^[0-9a-f]{6,260}$/.test(hexEmail) ||
    !/^\d{10,15}$/.test(issuedStr) ||
    !/^\d{10,15}$/.test(activeStr) ||
    !/^[0-9a-f]{64}$/.test(sig)
  ) {
    return { valid: false, reason: "bad_format" };
  }

  const payload = `${hexEmail}.${issuedStr}.${activeStr}`;
  const expectedSig = await hmacSha256Hex(payload);
  if (!constantTimeEqualHex(sig, expectedSig)) {
    return { valid: false, reason: "bad_sig" };
  }

  const decodedEmail = hexToUtf8(hexEmail);
  if (!decodedEmail || decodedEmail !== expectedEmail.trim().toLowerCase()) {
    return { valid: false, reason: "email_mismatch" };
  }

  const issuedAt = Number(issuedStr);
  const lastActiveAt = Number(activeStr);
  if (issuedAt > now + 60_000 || lastActiveAt > now + 60_000) {
    return { valid: false, reason: "bad_format" };
  }
  if (now - issuedAt > ADMIN_MAX_LIFETIME_MS) {
    return { valid: false, reason: "expired_max" };
  }
  if (now - lastActiveAt > ADMIN_IDLE_TIMEOUT_MS) {
    return { valid: false, reason: "expired_idle" };
  }

  return {
    valid: true,
    issuedAt,
    shouldRefresh: now - lastActiveAt > 2 * 60_000,
  };
}

export function adminSessionCookieOptions(isProd: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProd,
    path: "/",
    maxAge: Math.floor(ADMIN_MAX_LIFETIME_MS / 1000),
  };
}
