import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isAdminEmail } from "@/lib/auth";
import {
  ADMIN_SESSION_COOKIE,
  adminSessionCookieOptions,
  issueAdminSessionStamp,
} from "@/lib/admin-session";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { readBoundedJson, verifySameOrigin } from "@/lib/security";
import { writeAuditLog } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIN_FAIL_LATENCY_MS = 380;

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(1).max(200),
});

async function padFailureLatency(startedAt: number) {
  const jitter = Math.floor(Math.random() * 60);
  const remaining = MIN_FAIL_LATENCY_MS + jitter - (Date.now() - startedAt);
  if (remaining > 0) {
    await new Promise((r) => setTimeout(r, remaining));
  }
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();

  if (!verifySameOrigin(req)) {
    return NextResponse.json({ ok: false, error: "invalidLogin" }, { status: 403 });
  }

  const ip = clientIp(req.headers);
  if (!(await distributedRateLimit(`admin-login:ip:${ip}`, 6, 15 * 60_000))) {
    return NextResponse.json({ ok: false, error: "rateLimited" }, { status: 429 });
  }

  const bodyRes = await readBoundedJson(req, 1024);
  if (!bodyRes.ok) {
    await padFailureLatency(startedAt);
    return NextResponse.json({ ok: false, error: "invalidLogin" }, { status: bodyRes.status });
  }

  const parsed = loginSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    await padFailureLatency(startedAt);
    return NextResponse.json({ ok: false, error: "invalidLogin" }, { status: 400 });
  }

  const { email, password } = parsed.data;
  if (!(await distributedRateLimit(`admin-login:email:${email}`, 6, 15 * 60_000))) {
    return NextResponse.json({ ok: false, error: "rateLimited" }, { status: 429 });
  }

  // Zero email-enumeration: do not contact Supabase Auth for non-whitelisted emails,
  // and return the exact same 401 status + padded latency so attackers cannot probe ADMIN_EMAILS.
  if (!isAdminEmail(email)) {
    await writeAuditLog({
      actor: email,
      action: "ADMIN_LOGIN_FAILED",
      ip,
      metadata: { reason: "non_whitelisted_email" },
    });
    await padFailureLatency(startedAt);
    return NextResponse.json({ ok: false, error: "invalidLogin" }, { status: 401 });
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !data.user || !data.user.email_confirmed_at) {
    if (data?.user) {
      await supabase.auth.signOut({ scope: "local" });
    }
    await writeAuditLog({
      actor: email,
      action: "ADMIN_LOGIN_FAILED",
      ip,
      metadata: { reason: error ? "invalid_credentials" : "unconfirmed_email" },
    });
    await padFailureLatency(startedAt);
    return NextResponse.json({ ok: false, error: "invalidLogin" }, { status: 401 });
  }

  await writeAuditLog({
    actor: email,
    action: "ADMIN_LOGIN_SUCCESS",
    ip,
  });

  const stamp = await issueAdminSessionStamp(email);
  const res = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
  res.cookies.set(
    ADMIN_SESSION_COOKIE,
    stamp,
    adminSessionCookieOptions(process.env.NODE_ENV === "production"),
  );
  return res;
}
