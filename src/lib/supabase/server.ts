import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

const isProd = process.env.NODE_ENV === "production";

export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, {
                ...options,
                // Enforce HttpOnly so client-side JS / extensions can NEVER read admin session JWTs
                httpOnly: true,
                sameSite: "lax",
                secure: isProd,
                path: "/",
              }),
            );
          } catch {
            // Called from a Server Component — middleware refreshes sessions.
          }
        },
      },
    },
  );
}
