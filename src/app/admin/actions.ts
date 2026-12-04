"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAdmin, getRequestIp, requireAdmin, verifyAdminStepUpPassword } from "@/lib/auth";
import { ADMIN_SESSION_COOKIE } from "@/lib/admin-session";
import { cashSchema, cuidParamSchema, settingsSchema } from "@/lib/validation";
import { normalizeTrxId } from "@/lib/mask";
import { sendReceiptEmail } from "@/lib/email";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { distributedRateLimit } from "@/lib/rate-limit";
import { writeAuditLog } from "@/lib/audit";
import { computePaymentAccountsSeal } from "@/lib/security";

type Tx = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
const HIGH_VALUE_CASH = 10_000;
export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

/** Atomic PostgreSQL sequence — race-free & never reuses an anonymous donor ID */
async function nextAnonymousSeq(tx: Tx): Promise<number> {
  const rows = await tx.$queryRaw<{ seq: number }[]>`
    SELECT nextval('"anonymous_donor_seq"')::int AS "seq"
  `;
  const seq = rows[0]?.seq;
  if (!seq || !Number.isSafeInteger(seq) || seq < 1) {
    throw new Error("SEQ_ERROR");
  }
  return seq;
}

async function receiptFor(c: {
  id: string;
  donorEmail: string | null;
  donorName: string;
  isAnonymous: boolean;
  anonymousSeq: number | null;
  amount: number;
  paymentMethod: string;
  trxId: string | null;
  verifiedAt: Date | null;
}) {
  if (!c.donorEmail) return { sent: false as const, reason: "no_email" };
  const s = await prisma.campaignSettings.findUnique({
    where: { id: 1 },
    select: { candidateNameBn: true, candidateNameEn: true, municipalityBn: true, municipalityEn: true },
  });
  return sendReceiptEmail({
    id: c.id,
    to: c.donorEmail,
    donorName: c.donorName,
    isAnonymous: c.isAnonymous,
    anonymousSeq: c.anonymousSeq,
    amount: c.amount,
    paymentMethod: c.paymentMethod,
    trxId: c.trxId,
    verifiedAt: c.verifiedAt ?? new Date(),
    candidateNameBn: s?.candidateNameBn ?? "",
    candidateNameEn: s?.candidateNameEn ?? "",
    municipalityBn: s?.municipalityBn ?? "",
    municipalityEn: s?.municipalityEn ?? "",
  });
}

function revalidateAll() {
  revalidatePath("/");
  revalidatePath("/admin", "layout");
}

function emailNote(r: { sent: boolean; reason?: string }) {
  if (r.sent) return " Receipt emailed.";
  if (r.reason === "no_email") return "";
  if (r.reason === "no_api_key") return " (Receipt skipped: RESEND_API_KEY not set.)";
  return " (Receipt email failed — check logs.)";
}

async function authorizeAction(): Promise<{ ok: true; admin: string } | { ok: false; error: string }> {
  try {
    const admin = await requireAdmin();
    return { ok: true, admin };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "FORBIDDEN_ORIGIN") {
      return { ok: false, error: "Cross-origin action blocked." };
    }
    return { ok: false, error: "Session expired — please sign in again." };
  }
}

export async function approveContribution(
  rawId: string,
  expectedAmount: number,
  expectedTrxId: string,
): Promise<ActionResult> {
  const auth = await authorizeAction();
  if (!auth.ok) return auth;
  const admin = auth.admin;
  const ip = await getRequestIp();
  if (!(await distributedRateLimit(`admin-act:${admin}`, 60, 60_000))) {
    return { ok: false, error: "Too many actions. Please wait a moment." };
  }

  const idParsed = cuidParamSchema.safeParse(rawId);
  if (
    !idParsed.success ||
    typeof expectedAmount !== "number" ||
    !Number.isSafeInteger(expectedAmount) ||
    expectedAmount < 1 ||
    typeof expectedTrxId !== "string"
  ) {
    return { ok: false, error: "Invalid verification parameters." };
  }
  const id = idParsed.data;
  const cleanExpectedTrx = normalizeTrxId(expectedTrxId);

  try {
    const updated = await prisma.$transaction(async (tx) => {
      // Acquire row-level FOR UPDATE lock and assert exact amount & TrxID match what the admin verified
      const locked = await tx.$queryRaw<
        { id: string; status: string; isAnonymous: boolean; amount: number; trxId: string | null }[]
      >`
        SELECT "id", "status"::text AS "status", "isAnonymous", "amount", "trxId"
        FROM "Contribution"
        WHERE "id" = ${id}
        FOR UPDATE
      `;
      const row = locked[0];
      if (!row) throw new Error("NOT_FOUND");
      if (row.status !== "PENDING") throw new Error("NOT_PENDING");
      if (row.amount !== expectedAmount || (row.trxId ?? "") !== cleanExpectedTrx) {
        throw new Error("MISMATCH");
      }

      const anonymousSeq = row.isAnonymous ? await nextAnonymousSeq(tx) : null;

      const res = await tx.contribution.updateMany({
        where: { id, status: "PENDING" },
        data: { status: "APPROVED", anonymousSeq, verifiedAt: new Date(), verifiedBy: admin },
      });
      if (res.count !== 1) throw new Error("NOT_PENDING");

      return tx.contribution.findUniqueOrThrow({
        where: { id },
        select: {
          id: true,
          donorEmail: true,
          donorName: true,
          isAnonymous: true,
          anonymousSeq: true,
          amount: true,
          paymentMethod: true,
          trxId: true,
          verifiedAt: true,
        },
      });
    });

    await writeAuditLog({
      actor: admin,
      action: "APPROVE_CONTRIBUTION",
      targetId: updated.id,
      ip,
      metadata: {
        amount: updated.amount,
        paymentMethod: updated.paymentMethod,
        trxId: updated.trxId,
        anonymousSeq: updated.anonymousSeq,
      },
    });

    const r = await receiptFor(updated);
    revalidateAll();
    return { ok: true, message: "Approved." + emailNote(r) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "NOT_FOUND") return { ok: false, error: "Contribution not found." };
    if (msg === "NOT_PENDING") return { ok: false, error: "Already processed by another admin." };
    if (msg === "MISMATCH") return { ok: false, error: "Amount or TrxID mismatch — refresh and re-verify." };
    console.error("[approve]", e);
    return { ok: false, error: "Failed to approve. Try again." };
  }
}

export async function rejectContribution(rawId: string): Promise<ActionResult> {
  const auth = await authorizeAction();
  if (!auth.ok) return auth;
  const admin = auth.admin;
  const ip = await getRequestIp();
  if (!(await distributedRateLimit(`admin-act:${admin}`, 60, 60_000))) {
    return { ok: false, error: "Too many actions. Please wait a moment." };
  }

  const idParsed = cuidParamSchema.safeParse(rawId);
  if (!idParsed.success) {
    return { ok: false, error: "Invalid contribution ID." };
  }
  const id = idParsed.data;

  const target = await prisma.contribution.findUnique({
    where: { id },
    select: { amount: true, paymentMethod: true, trxId: true },
  });

  const res = await prisma.contribution.updateMany({
    where: { id, status: "PENDING" },
    data: { status: "REJECTED", verifiedAt: new Date(), verifiedBy: admin },
  });
  if (res.count !== 1) return { ok: false, error: "Already processed by another admin." };

  await writeAuditLog({
    actor: admin,
    action: "REJECT_CONTRIBUTION",
    targetId: id,
    ip,
    metadata: {
      amount: target?.amount ?? null,
      paymentMethod: target?.paymentMethod ?? null,
      trxId: target?.trxId ?? null,
    },
  });

  revalidateAll();
  return { ok: true, message: "Rejected." };
}

export async function addCashContribution(input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction();
  if (!auth.ok) return auth;
  const admin = auth.admin;
  const ip = await getRequestIp();
  if (!(await distributedRateLimit(`admin-cash:${admin}`, 20, 60_000))) {
    return { ok: false, error: "Too many cash entries. Please wait a moment." };
  }

  const parsed = cashSchema.safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { ok: false, error: `Invalid ${String(i?.path[0] ?? "input")}: ${i?.message ?? ""}` };
  }
  const d = parsed.data;

  // High-value cash entries (>= ৳10,000) require password re-authentication
  if (d.amount >= HIGH_VALUE_CASH) {
    const pw = (input as { stepUpPassword?: unknown })?.stepUpPassword;
    const step = await verifyAdminStepUpPassword(
      admin,
      typeof pw === "string" ? pw : null,
      ip,
      "high_value_cash",
    );
    if (!step.ok) return { ok: false, error: step.error };
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const anonymousSeq = d.isAnonymous ? await nextAnonymousSeq(tx) : null;
      return tx.contribution.create({
        data: {
          paymentMethod: "CASH",
          amount: d.amount,
          donorName: d.donorName,
          donorEmail: d.donorEmail ? d.donorEmail.toLowerCase() : null,
          isAnonymous: d.isAnonymous,
          anonymousSeq,
          note: d.note || null,
          status: "APPROVED",
          verifiedAt: new Date(),
          verifiedBy: admin,
        },
        select: {
          id: true,
          donorEmail: true,
          donorName: true,
          isAnonymous: true,
          anonymousSeq: true,
          amount: true,
          paymentMethod: true,
          trxId: true,
          verifiedAt: true,
        },
      });
    });

    await writeAuditLog({
      actor: admin,
      action: "ADD_CASH_CONTRIBUTION",
      targetId: created.id,
      ip,
      metadata: {
        amount: created.amount,
        donorName: created.donorName,
        isAnonymous: created.isAnonymous,
        anonymousSeq: created.anonymousSeq,
      },
    });

    const r = await receiptFor(created);
    revalidateAll();
    return { ok: true, message: "Cash contribution recorded." + emailNote(r) };
  } catch (e) {
    console.error("[cash]", e);
    return { ok: false, error: "Failed to save. Try again." };
  }
}

export async function updateSettings(input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction();
  if (!auth.ok) return auth;
  const admin = auth.admin;
  const ip = await getRequestIp();
  if (!(await distributedRateLimit(`admin-settings:${admin}`, 15, 60_000))) {
    return { ok: false, error: "Too many updates. Please wait a moment." };
  }

  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { ok: false, error: i?.message || `Invalid ${String(i?.path[0] ?? "input")}` };
  }
  const d = parsed.data;

  const previous = await prisma.campaignSettings.findUnique({
    where: { id: 1 },
    select: {
      bkashNumber: true,
      bkashType: true,
      nagadNumber: true,
      nagadType: true,
      bankDetailsBn: true,
      bankDetailsEn: true,
      targetAmount: true,
      candidatePhotoUrl: true,
    },
  });

  const data = {
    candidateNameBn: d.candidateNameBn,
    candidateNameEn: d.candidateNameEn,
    designationBn: d.designationBn,
    designationEn: d.designationEn,
    municipalityBn: d.municipalityBn,
    municipalityEn: d.municipalityEn,
    candidatePhotoUrl: d.candidatePhotoUrl ?? null,
    targetAmount: d.targetAmount ?? null,
    showTarget: d.showTarget,
    bkashNumber: d.bkashNumber ?? null,
    bkashType: d.bkashType ?? null,
    nagadNumber: d.nagadNumber ?? null,
    nagadType: d.nagadType ?? null,
    bankDetailsBn: d.bankDetailsBn ?? null,
    bankDetailsEn: d.bankDetailsEn ?? null,
  };

  const paymentAccountsChanged =
    (previous?.bkashNumber ?? null) !== data.bkashNumber ||
    (previous?.bkashType ?? null) !== data.bkashType ||
    (previous?.nagadNumber ?? null) !== data.nagadNumber ||
    (previous?.nagadType ?? null) !== data.nagadType ||
    (previous?.bankDetailsBn ?? null) !== data.bankDetailsBn ||
    (previous?.bankDetailsEn ?? null) !== data.bankDetailsEn;

  // Changing where donors send money is the #1 fraud vector: require password re-authentication
  if (paymentAccountsChanged) {
    const pw = (input as { stepUpPassword?: unknown })?.stepUpPassword;
    const step = await verifyAdminStepUpPassword(
      admin,
      typeof pw === "string" ? pw : null,
      ip,
      "payment_account_change",
    );
    if (!step.ok) return { ok: false, error: step.error };
  }

  const newSeal = computePaymentAccountsSeal({
    bkashNumber: data.bkashNumber,
    bkashType: data.bkashType,
    nagadNumber: data.nagadNumber,
    nagadType: data.nagadType,
    bankDetailsBn: data.bankDetailsBn,
    bankDetailsEn: data.bankDetailsEn,
  });

  await prisma.$transaction(async (tx) => {
    await tx.campaignSettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
    await tx.$executeRaw`
      INSERT INTO "PaymentIntegritySeal" ("id", "seal", "sealedBy", "updatedAt")
      VALUES (1, ${newSeal}, ${admin}, NOW())
      ON CONFLICT ("id") DO UPDATE
      SET "seal" = EXCLUDED."seal", "sealedBy" = EXCLUDED."sealedBy", "updatedAt" = NOW()
    `;
  });

  await writeAuditLog({
    actor: admin,
    action: "UPDATE_CAMPAIGN_SETTINGS",
    targetId: "1",
    ip,
    metadata: {
      paymentAccountsChanged,
      previousBkash: previous?.bkashNumber ?? null,
      newBkash: data.bkashNumber,
      previousNagad: previous?.nagadNumber ?? null,
      newNagad: data.nagadNumber,
      targetAmount: data.targetAmount,
      showTarget: data.showTarget,
    },
  });

  revalidateAll();
  return { ok: true, message: "Settings saved." };
}

export async function signOut() {
  const admin = await getAdmin();
  const ip = await getRequestIp();
  if (admin) {
    await writeAuditLog({ actor: admin, action: "ADMIN_LOGOUT", ip });
  }
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  const cookieStore = await cookies();
  cookieStore.delete(ADMIN_SESSION_COOKIE);
  redirect("/admin/login");
}
