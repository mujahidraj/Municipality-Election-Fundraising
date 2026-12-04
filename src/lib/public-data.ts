import "server-only";
import { Prisma, type PaymentMethod } from "@prisma/client";
import { prisma } from "./prisma";
import { maskTrxId } from "./mask";
import { sanitizeText, verifyPaymentAccountsSeal } from "./security";
import { rateLimit } from "./rate-limit";
import { writeAuditLog } from "./audit";

/**
 * PUBLIC DATA LAYER
 * Every query here uses an explicit `select` and NEVER returns
 * senderAccount, donorEmail, verifiedBy, note, or the unmasked trxId to the client.
 * Payment account numbers are cryptographically verified against `PaymentIntegritySeal`
 * on every render — direct DB tampering automatically locks down displayed numbers.
 */

export type PublicLedgerEntry = {
  id: string;
  /** null when anonymous — client renders "Well-Wisher #seq" / "শুভাকাঙ্ক্ষী #seq" */
  donorName: string | null;
  isAnonymous: boolean;
  anonymousSeq: number | null;
  amount: number;
  paymentMethod: PaymentMethod;
  verifiedAt: string | null;
  createdAt: string;
  maskedTrxId: string | null;
};

export type PublicStats = {
  total: number;
  count: number;
  lastUpdated: string | null;
};

export type PublicSettings = {
  candidateNameBn: string;
  candidateNameEn: string;
  designationBn: string;
  designationEn: string;
  municipalityBn: string;
  municipalityEn: string;
  candidatePhotoUrl: string | null;
  targetAmount: number | null;
  showTarget: boolean;
  bkashNumber: string | null;
  bkashType: string | null;
  nagadNumber: string | null;
  nagadType: string | null;
  bankDetailsBn: string | null;
  bankDetailsEn: string | null;
  paymentSealVerified: boolean;
};

const FALLBACK_SETTINGS: PublicSettings = {
  candidateNameBn: "প্রার্থীর নাম",
  candidateNameEn: "Candidate Name",
  designationBn: "মেয়র প্রার্থী",
  designationEn: "Mayoral Candidate",
  municipalityBn: "পৌরসভা",
  municipalityEn: "Municipality",
  candidatePhotoUrl: null,
  targetAmount: null,
  showTarget: false,
  bkashNumber: null,
  bkashType: null,
  nagadNumber: null,
  nagadType: null,
  bankDetailsBn: null,
  bankDetailsEn: null,
  paymentSealVerified: false,
};

export async function getPublicSettings(): Promise<PublicSettings> {
  const [s, sealRows] = await Promise.all([
    prisma.campaignSettings.findUnique({
      where: { id: 1 },
      select: {
        candidateNameBn: true,
        candidateNameEn: true,
        designationBn: true,
        designationEn: true,
        municipalityBn: true,
        municipalityEn: true,
        candidatePhotoUrl: true,
        targetAmount: true,
        showTarget: true,
        bkashNumber: true,
        bkashType: true,
        nagadNumber: true,
        nagadType: true,
        bankDetailsBn: true,
        bankDetailsEn: true,
      },
    }),
    prisma.$queryRaw<{ seal: string }[]>`
      SELECT "seal" FROM "PaymentIntegritySeal" WHERE "id" = 1 LIMIT 1
    `.catch(() => []),
  ]);

  if (!s) return FALLBACK_SETTINGS;

  const sealOk = verifyPaymentAccountsSeal(
    {
      bkashNumber: s.bkashNumber,
      bkashType: s.bkashType,
      nagadNumber: s.nagadNumber,
      nagadType: s.nagadType,
      bankDetailsBn: s.bankDetailsBn,
      bankDetailsEn: s.bankDetailsEn,
    },
    sealRows[0]?.seal,
  );

  if (!sealOk) {
    // Direct database tampering or missing seal detected: strip all payment numbers & alert audit trail!
    if (rateLimit("critical-payment-seal-alert", 1, 10 * 60_000)) {
      await writeAuditLog({
        actor: "system-integrity-monitor",
        action: "CRITICAL_PAYMENT_SEAL_MISMATCH",
        targetId: "1",
        metadata: { hasSealRow: Boolean(sealRows[0]?.seal) },
      });
    }
    return {
      ...s,
      bkashNumber: null,
      bkashType: null,
      nagadNumber: null,
      nagadType: null,
      bankDetailsBn: null,
      bankDetailsEn: null,
      paymentSealVerified: false,
    };
  }

  return { ...s, paymentSealVerified: true };
}

export async function getPublicStats(): Promise<PublicStats> {
  const agg = await prisma.contribution.aggregate({
    where: { status: "APPROVED" },
    _sum: { amount: true },
    _count: { _all: true },
    _max: { verifiedAt: true },
  });
  return {
    total: agg._sum.amount ?? 0,
    count: agg._count._all,
    lastUpdated: agg._max.verifiedAt?.toISOString() ?? null,
  };
}

const ledgerSelect = {
  id: true,
  donorName: true,
  isAnonymous: true,
  anonymousSeq: true,
  amount: true,
  paymentMethod: true,
  verifiedAt: true,
  createdAt: true,
  trxId: true,
} satisfies Prisma.ContributionSelect;

type LedgerRow = Prisma.ContributionGetPayload<{ select: typeof ledgerSelect }>;

function toPublic(r: LedgerRow): PublicLedgerEntry {
  return Object.freeze({
    id: r.id,
    donorName: r.isAnonymous ? null : r.donorName,
    isAnonymous: r.isAnonymous,
    anonymousSeq: r.isAnonymous ? r.anonymousSeq : null,
    amount: r.amount,
    paymentMethod: r.paymentMethod,
    verifiedAt: r.verifiedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    maskedTrxId: maskTrxId(r.trxId),
  });
}

export const LEDGER_PAGE_SIZE = 20;

export async function getPublicLedger(opts: {
  q?: string;
  cursor?: string | null;
  take?: number;
}): Promise<{ items: PublicLedgerEntry[]; nextCursor: string | null; total: number }> {
  const take = Math.min(Math.max(1, opts.take ?? LEDGER_PAGE_SIZE), 50);
  const rawQ = sanitizeText(opts.q ?? "").replace(/[%_\\]/g, "").slice(0, 60);
  const safeCursor =
    opts.cursor && /^[a-z0-9]{20,36}$/i.test(opts.cursor) ? opts.cursor : null;

  const where: Prisma.ContributionWhereInput = { status: "APPROVED" };
  if (rawQ) {
    const or: Prisma.ContributionWhereInput[] = [];
    if (rawQ.length >= 2) {
      or.push({ isAnonymous: false, donorName: { contains: rawQ, mode: "insensitive" } });
    }
    if (/^[A-Za-z0-9]{4}$/.test(rawQ)) {
      or.push({ trxIdLast4: rawQ.toUpperCase() });
    }
    const seq = rawQ.replace(/^#/, "");
    if (/^\d{1,7}$/.test(seq)) {
      const seqNum = Number(seq);
      if (seqNum >= 1) or.push({ isAnonymous: true, anonymousSeq: seqNum });
    }
    if (or.length === 0) {
      return { items: [], nextCursor: null, total: 0 };
    }
    where.OR = or;
  }

  try {
    const [rows, total] = await Promise.all([
      prisma.contribution.findMany({
        where,
        select: ledgerSelect,
        orderBy: [{ verifiedAt: "desc" }, { id: "desc" }],
        take: take + 1,
        ...(safeCursor ? { cursor: { id: safeCursor }, skip: 1 } : {}),
      }),
      prisma.contribution.count({ where }),
    ]);

    const hasMore = rows.length > take;
    const items = rows.slice(0, take).map(toPublic);
    return { items, nextCursor: hasMore ? items[items.length - 1].id : null, total };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") {
      return { items: [], nextCursor: null, total: 0 };
    }
    throw e;
  }
}
