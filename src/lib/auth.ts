import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "./supabase/server";
import { clientIp, distributedRateLimit } from "./rate-limit";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionStamp } from "./admin-session";
import { writeAuditLog } from "./audit";

export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return adminEmails().includes(email.toLowerCase());
}

/**
 * Verify Origin / Host / Sec-Fetch-Site inside Server Actions to block
 * X-Forwarded-Host poisoning & cross-site action invocations.
 */
async function verifyActionSameOrigin(): Promise<boolean> {
  const h = await headers();
  const secFetchSite = h.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }
  const directHost = (h.get("host") || "").split(",")[0].trim().toLowerCase();
  if (!directHost) return false;

  let canonicalHost: string | null = null;
  if (process.env.NEXT_PUBLIC_SITE_URL) {
    try {
      canonicalHost = new URL(process.env.NEXT_PUBLIC_SITE_URL).host.toLowerCase();
    } catch {
      canonicalHost = null;
    }
  }

  const xfh = h.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
  if (xfh && xfh !== directHost && xfh !== canonicalHost) {
    return false;
  }

  const origin = h.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return (
        originHost === directHost ||
        (process.env.NODE_ENV === "production" && originHost === canonicalHost)
      );
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Validates:
 *  1. Supabase JWT with Supabase Auth (`getUser()`)
 *  2. Confirmed email + ADMIN_EMAILS whitelist
 *  3. Cryptographic `admin_sess` SameSite=Strict stamp (30m idle timeout & 8h max lifetime)
 */
export async function getAdmin(): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  const email = data.user.email?.toLowerCase() ?? "";
  const confirmed = Boolean(data.user.email_confirmed_at);
  if (!confirmed || !isAdminEmail(email)) {
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      // Read-only Server Component context; middleware clears cookies.
    }
    return null;
  }

  const cookieStore = await cookies();
  const stamp = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
  const check = await verifyAdminSessionStamp(stamp, email);
  if (!check.valid) {
    try {
      cookieStore.delete(ADMIN_SESSION_COOKIE);
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      // Middleware handles redirect & cookie cleanup on page loads.
    }
    return null;
  }

  return email;
}

/** For pages: redirect to login when not an admin. */
export async function requireAdminPage(): Promise<string> {
  const email = await getAdmin();
  if (!email) redirect("/admin/login");
  return email;
}

/** For Server Actions / Route Handlers: enforce same-origin + strict admin session. */
export async function requireAdmin(): Promise<string> {
  if (!(await verifyActionSameOrigin())) {
    throw new Error("FORBIDDEN_ORIGIN");
  }
  const email = await getAdmin();
  if (!email) throw new Error("UNAUTHORIZED");
  return email;
}

export async function getRequestIp(): Promise<string> {
  const h = await headers();
  return clientIp(h);
}

/**
 * Step-Up Password Re-Authentication for critical money operations
 * (changing bKash/Nagad/Bank numbers or recording high-value cash donations).
 * Uses a stateless Supabase client so existing cookies are untouched, and logs failures.
 */
export async function verifyAdminStepUpPassword(
  adminEmail: string,
  password: string | undefined | null,
  ip: string,
  reason: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!password || typeof password !== "string" || password.length < 1 || password.length > 200) {
    return { ok: false, error: "Enter your current admin password to authorize this change." };
  }

  if (!(await distributedRateLimit(`stepup:${adminEmail}`, 5, 15 * 60_000))) {
    return { ok: false, error: "Too many failed password checks. Locked for 15 minutes." };
  }

  const ephemeral = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  const { data, error } = await ephemeral.auth.signInWithPassword({
    email: adminEmail,
    password,
  });

  if (error || !data.user || data.user.email?.toLowerCase() !== adminEmail) {
    await writeAuditLog({
      actor: adminEmail,
      action: "ADMIN_LOGIN_FAILED",
      ip,
      metadata: { context: "step_up_reauth_failed", reason },
    });
    return { ok: false, error: "Incorrect admin password. Change rejected." };
  }

  // Revoke ONLY this ephemeral verification session (`scope: "local"`).
  // Calling `signOut()` without `{ scope: "local" }` defaults to `scope: "global"` in Supabase v2,
  // which would revoke the admin's active browser session!
  await ephemeral.auth.signOut({ scope: "local" });
  return { ok: true };
}
