import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { contributionSchema } from "@/lib/validation";
import { canonicalBdPhone, last4 } from "@/lib/mask";
import { clientIp, distributedRateLimit, rateLimit } from "@/lib/rate-limit";
import {
  consumeFormTokenOnce,
  createFormToken,
  readBoundedJson,
  verifySameOrigin,
} from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PENDING_QUEUE = 2000;

/** Issue a fresh HMAC-signed anti-bot form token when submitting another donation */
export async function GET(req: NextRequest) {
  const ip = clientIp(req.headers);
  if (!rateLimit(`token:${ip}`, 20, 60_000)) {
    return NextResponse.json({ ok: false, error: "rateLimited" }, { status: 429 });
  }
  return NextResponse.json(
    { ok: true, formToken: createFormToken() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ ok: false, error: "generic" }, { status: 403 });
  }

  const ip = clientIp(req.headers);

  // Global burst cap + distributed DB-backed per-IP limits (survives serverless cold starts)
  if (
    !rateLimit("sub:global:1m", 120, 60_000) ||
    !(await distributedRateLimit(`sub:10m:${ip}`, 5, 10 * 60_000)) ||
    !(await distributedRateLimit(`sub:1d:${ip}`, 20, 24 * 3600_000))
  ) {
    return NextResponse.json({ ok: false, error: "rateLimited" }, { status: 429 });
  }

  const bodyRes = await readBoundedJson(req, 4096);
  if (!bodyRes.ok) {
    return NextResponse.json({ ok: false, error: "generic" }, { status: bodyRes.status });
  }

  const parsed = contributionSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const k = String(issue.path[0] ?? "form");
      if (!fieldErrors[k]) fieldErrors[k] = issue.message;
    }
    return NextResponse.json({ ok: false, error: "validation", fieldErrors }, { status: 422 });
  }
  const d = parsed.data;

  // Honeypot + single-use cryptographic HMAC timing token check:
  // Add small randomized jitter (60-130ms) so bots cannot distinguish trap responses by latency.
  const trapDelay = () => new Promise((r) => setTimeout(r, 60 + Math.floor(Math.random() * 70)));
  if (d.website && d.website.trim() !== "") {
    await trapDelay();
    return NextResponse.json({ ok: true });
  }
  const tokenCheck = await consumeFormTokenOnce(d.formToken, 2500, 2 * 60 * 60 * 1000);
  if (!tokenCheck.valid || tokenCheck.tooFast) {
    await trapDelay();
    return NextResponse.json({ ok: true });
  }

  const trxId = d.trxId;
  const senderAccount =
    d.paymentMethod === "BANK"
      ? d.senderAccount.trim()
      : canonicalBdPhone(d.senderAccount);

  // Distributed per-sender rate limit
  if (!(await distributedRateLimit(`sub:sender:${senderAccount}`, 5, 60 * 60_000))) {
    return NextResponse.json({ ok: false, error: "rateLimited" }, { status: 429 });
  }

  // Circuit-breaker: prevent slow-drip queue exhaustion if unverified queue reaches cap
  const pendingCount = await prisma.contribution.count({ where: { status: "PENDING" } });
  if (pendingCount >= MAX_PENDING_QUEUE) {
    return NextResponse.json({ ok: false, error: "rateLimited" }, { status: 429 });
  }

  // Issue a replacement token for genuine users who hit a recoverable validation/duplicate error below
  const retryToken = createFormToken(Date.now() - 3000);

  if (d.paymentMethod === "BKASH" || d.paymentMethod === "NAGAD") {
    const settings = await prisma.campaignSettings.findUnique({
      where: { id: 1 },
      select: { bkashNumber: true, nagadNumber: true },
    });
    const ownBkash = settings?.bkashNumber ? canonicalBdPhone(settings.bkashNumber) : null;
    const ownNagad = settings?.nagadNumber ? canonicalBdPhone(settings.nagadNumber) : null;
    if (senderAccount === ownBkash || senderAccount === ownNagad) {
      return NextResponse.json(
        {
          ok: false,
          error: "validation",
          fieldErrors: { senderAccount: "senderSameAsReceiver" },
          nextFormToken: retryToken,
        },
        { status: 422 },
      );
    }
  }

  const existing = await prisma.contribution.findUnique({ where: { trxId }, select: { id: true } });
  if (existing) {
    return NextResponse.json(
      { ok: false, error: "duplicate", fieldErrors: { trxId: "duplicate" }, nextFormToken: retryToken },
      { status: 409 },
    );
  }

  try {
    await prisma.contribution.create({
      data: {
        paymentMethod: d.paymentMethod,
        senderAccount,
        trxId,
        trxIdLast4: last4(trxId),
        amount: d.amount,
        donorName: d.donorName,
        donorEmail: d.donorEmail ? d.donorEmail.toLowerCase() : null,
        isAnonymous: d.isAnonymous,
        status: "PENDING",
      },
      select: { id: true },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return NextResponse.json(
        { ok: false, error: "duplicate", fieldErrors: { trxId: "duplicate" }, nextFormToken: retryToken },
        { status: 409 },
      );
    }
    console.error("[contributions] create failed", e);
    return NextResponse.json({ ok: false, error: "generic", nextFormToken: retryToken }, { status: 500 });
  }

  return NextResponse.json(
    { ok: true, trxId },
    { headers: { "Cache-Control": "no-store" } },
  );
}
