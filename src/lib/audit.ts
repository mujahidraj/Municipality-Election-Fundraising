import "server-only";
import crypto from "crypto";
import { prisma } from "./prisma";
import { computeAuditEntryHash } from "./security";

export type AuditAction =
  | "ADMIN_LOGIN_SUCCESS"
  | "ADMIN_LOGIN_FAILED"
  | "ADMIN_LOGOUT"
  | "APPROVE_CONTRIBUTION"
  | "REJECT_CONTRIBUTION"
  | "ADD_CASH_CONTRIBUTION"
  | "UPDATE_CAMPAIGN_SETTINGS"
  | "UPLOAD_CANDIDATE_PHOTO"
  | "EXPORT_LEDGER"
  | "CRITICAL_PAYMENT_SEAL_MISMATCH";

export const AUDIT_GENESIS_HASH = "GENESIS_00000000000000000000000000000000000000000000000000000000";

function canonicalizeJson(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort();
  const sorted: Record<string, unknown> = {};
  for (const k of keys) sorted[k] = obj[k];
  return JSON.stringify(sorted);
}

/**
 * Append-only, cryptographically hash-chained (`prevHash` -> `entryHash`) audit logger.
 * Serialized via PostgreSQL transaction-scoped advisory lock `pg_advisory_xact_lock(918273)`
 * (100% compatible with PgBouncer transaction pooling) so concurrent writes form a linear chain.
 */
export async function writeAuditLog(entry: {
  actor: string;
  action: AuditAction;
  targetId?: string | null;
  ip?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const id = crypto.randomUUID();
    const createdAt = new Date();
    const createdAtIso = createdAt.toISOString();
    const canonicalDetails = canonicalizeJson(entry.metadata ?? {});

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(918273)`;
      const prevRows = await tx.$queryRaw<{ entryHash: string | null }[]>`
        SELECT "entryHash"
        FROM "AuditLog"
        WHERE "entryHash" IS NOT NULL
        ORDER BY "seq" DESC
        LIMIT 1
      `;
      const prevHash = prevRows[0]?.entryHash || AUDIT_GENESIS_HASH;
      const entryHash = computeAuditEntryHash({
        prevHash,
        id,
        actor: entry.actor,
        action: entry.action,
        targetId: entry.targetId ?? null,
        ip: entry.ip ?? null,
        canonicalDetails,
        createdAtIso,
      });

      await tx.$executeRaw`
        INSERT INTO "AuditLog" ("id", "actor", "action", "targetId", "ip", "details", "detailsText", "prevHash", "entryHash", "createdAt")
        VALUES (
          ${id},
          ${entry.actor},
          ${entry.action},
          ${entry.targetId ?? null},
          ${entry.ip ?? null},
          ${canonicalDetails}::jsonb,
          ${canonicalDetails},
          ${prevHash},
          ${entryHash},
          ${createdAt}
        )
      `;
    });
  } catch (e) {
    console.error("[audit] failed to write audit log", entry.action, e);
  }
}

export type AuditLogRow = {
  seq: number;
  id: string;
  actor: string;
  action: string;
  targetId: string | null;
  ip: string | null;
  details: Record<string, unknown>;
  detailsText: string | null;
  prevHash: string | null;
  entryHash: string | null;
  createdAt: Date;
};

export async function getRecentAuditLogs(limit = 25): Promise<AuditLogRow[]> {
  const safeLimit = Math.min(Math.max(1, limit), 100);
  try {
    return await prisma.$queryRaw<AuditLogRow[]>`
      SELECT "seq"::int AS "seq", "id", "actor", "action", "targetId", "ip", "details", "detailsText", "prevHash", "entryHash", "createdAt"
      FROM "AuditLog"
      ORDER BY "seq" DESC
      LIMIT ${safeLimit}
    `;
  } catch {
    return [];
  }
}

/**
 * Strictly FAIL-CLOSED cryptographic hash-chain verifier:
 *  - Verifies EVERY chained row without an arbitrary row cap
 *  - Detects any unhashed (`entryHash IS NULL`) row injected after chain genesis
 *  - Returns `intact: false` on ANY SQL/verification error (never fails open)
 */
export async function verifyAuditChain(): Promise<{
  intact: boolean;
  chainedCount: number;
  brokenAtId?: string;
}> {
  try {
    // Reject if any unhashed row was injected after the first hash-chained entry
    const gapRows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "AuditLog"
      WHERE "entryHash" IS NULL
        AND "seq" > COALESCE((SELECT MIN("seq") FROM "AuditLog" WHERE "entryHash" IS NOT NULL), 9223372036854775807)
      LIMIT 1
    `;
    if (gapRows.length > 0) {
      return { intact: false, chainedCount: 0, brokenAtId: gapRows[0].id };
    }

    const rows = await prisma.$queryRaw<AuditLogRow[]>`
      SELECT "seq"::int AS "seq", "id", "actor", "action", "targetId", "ip", "details", "detailsText", "prevHash", "entryHash", "createdAt"
      FROM "AuditLog"
      WHERE "entryHash" IS NOT NULL
      ORDER BY "seq" ASC
    `;

    let expectedPrev = AUDIT_GENESIS_HASH;
    for (const r of rows) {
      if (!r.prevHash || !r.entryHash || r.prevHash !== expectedPrev) {
        return { intact: false, chainedCount: rows.length, brokenAtId: r.id };
      }
      const canonicalDetails = r.detailsText ?? canonicalizeJson(r.details ?? {});
      const recomputed = computeAuditEntryHash({
        prevHash: r.prevHash,
        id: r.id,
        actor: r.actor,
        action: r.action,
        targetId: r.targetId,
        ip: r.ip,
        canonicalDetails,
        createdAtIso: new Date(r.createdAt).toISOString(),
      });
      if (recomputed !== r.entryHash) {
        return { intact: false, chainedCount: rows.length, brokenAtId: r.id };
      }
      expectedPrev = r.entryHash;
    }

    return { intact: true, chainedCount: rows.length };
  } catch (e) {
    console.error("[audit] verifyAuditChain error (failing closed)", e);
    return { intact: false, chainedCount: 0, brokenAtId: "VERIFY_QUERY_ERROR" };
  }
}
