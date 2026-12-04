import { NextResponse, type NextRequest } from "next/server";
import { getPublicLedger } from "@/lib/public-data";
import { clientIp, distributedRateLimit, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ip = clientIp(req.headers);
  if (!rateLimit(`ledger:${ip}`, 60, 60_000)) {
    return NextResponse.json({ error: "rateLimited" }, { status: 429 });
  }
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") ?? "").trim().slice(0, 80);

  // Enforce distributed DB-backed rate limit on search queries to block automated trxIdLast4 enumeration
  if (q && !(await distributedRateLimit(`ledger-search:${ip}`, 25, 60_000))) {
    return NextResponse.json({ error: "rateLimited" }, { status: 429 });
  }

  const cursor = sp.get("cursor")?.slice(0, 48) ?? null;
  const data = await getPublicLedger({ q, cursor });
  return NextResponse.json(data, {
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
