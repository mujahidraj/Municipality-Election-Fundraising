import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  adminSessionCookieOptions,
  issueAdminSessionStamp,
  verifyAdminSessionStamp,
} from "@/lib/admin-session";

const isProd = process.env.NODE_ENV === "production";

function applyAdminHeaders(res: NextResponse): NextResponse {
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.headers.set("Pragma", "no-cache");
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return res;
}

/**
 * Refreshes the Supabase session cookie (strictly HttpOnly), enforces the SameSite=Strict
 * `admin_sess` idle (30m) & max-lifetime (8h) stamp, and gates BOTH /admin/* and /api/admin/*.
 */
export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;

  if (path === "/api/admin/login") {
    return applyAdminHeaders(NextResponse.next({ request }));
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, {
              ...options,
              httpOnly: true,
              sameSite: "lax",
              secure: isProd,
              path: "/",
            }),
          );
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isLogin = path === "/admin/login";
  const isApiAdmin = path.startsWith("/api/admin/");
  const allowed = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const email = user?.email?.toLowerCase() ?? "";
  const isWhitelisted = Boolean(user?.email_confirmed_at) && Boolean(email) && allowed.includes(email);

  let sessionValid = false;
  let refreshedStamp: string | null = null;

  if (isWhitelisted) {
    const rawStamp = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
    const stampCheck = await verifyAdminSessionStamp(rawStamp, email);
    if (stampCheck.valid) {
      sessionValid = true;
      if (stampCheck.shouldRefresh && stampCheck.issuedAt) {
        refreshedStamp = await issueAdminSessionStamp(email, stampCheck.issuedAt, Date.now());
      }
    }
  }

  if (user && !sessionValid) {
    await supabase.auth.signOut({ scope: "local" });
    response.cookies.delete(ADMIN_SESSION_COOKIE);
  }

  if (isApiAdmin && !sessionValid) {
    const unauth = NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    response.cookies.getAll().forEach((c) => unauth.cookies.set(c));
    unauth.cookies.delete(ADMIN_SESSION_COOKIE);
    return applyAdminHeaders(unauth);
  }

  if (!isLogin && !sessionValid) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin/login";
    url.search = user && !isWhitelisted ? "?error=unauthorized" : "";
    const redir = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redir.cookies.set(c));
    redir.cookies.delete(ADMIN_SESSION_COOKIE);
    return applyAdminHeaders(redir);
  }

  if (isLogin && sessionValid) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin";
    url.search = "";
    return applyAdminHeaders(NextResponse.redirect(url));
  }

  if (refreshedStamp) {
    response.cookies.set(
      ADMIN_SESSION_COOKIE,
      refreshedStamp,
      adminSessionCookieOptions(isProd),
    );
  }

  return applyAdminHeaders(response);
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
