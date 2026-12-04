-- ============================================================================
-- Financial Security & Integrity Hardening Migration
-- 1. Atomic sequence for anonymous donor IDs
-- 2. Strict CHECK constraints on Contribution & CampaignSettings
-- 3. Immutability trigger preventing modification or deletion of APPROVED money
-- 4. Append-only AuditLog table with RLS lockdown & anti-tamper trigger
-- ============================================================================

-- 1. Atomic PostgreSQL sequence for Well-Wisher / শুভাকাঙ্ক্ষী #ID
CREATE SEQUENCE IF NOT EXISTS "anonymous_donor_seq" START WITH 1 INCREMENT BY 1;

SELECT setval(
  '"anonymous_donor_seq"',
  GREATEST(COALESCE((SELECT MAX("anonymousSeq") FROM "Contribution"), 0), 1),
  EXISTS (SELECT 1 FROM "Contribution" WHERE "anonymousSeq" IS NOT NULL)
);

-- 2. Strict financial CHECK constraints on Contribution
ALTER TABLE "Contribution"
  ADD CONSTRAINT "contribution_amount_positive_chk"
    CHECK ("amount" >= 1 AND "amount" <= 10000000),
  ADD CONSTRAINT "contribution_trxid_normalized_chk"
    CHECK ("trxId" IS NULL OR ("trxId" = UPPER("trxId") AND "trxId" ~ '^[A-Z0-9]{6,40}$')),
  ADD CONSTRAINT "contribution_method_fields_chk"
    CHECK (
      ("paymentMethod" = 'CASH' AND "trxId" IS NULL AND "status" = 'APPROVED')
      OR ("paymentMethod" IN ('BKASH', 'NAGAD', 'BANK') AND "trxId" IS NOT NULL AND "senderAccount" IS NOT NULL)
    ),
  ADD CONSTRAINT "contribution_verified_audit_chk"
    CHECK (
      ("status" = 'PENDING')
      OR ("status" IN ('APPROVED', 'REJECTED') AND "verifiedAt" IS NOT NULL AND "verifiedBy" IS NOT NULL)
    ),
  ADD CONSTRAINT "contribution_anon_seq_chk"
    CHECK (
      ("status" <> 'APPROVED' OR "isAnonymous" = false)
      OR ("anonymousSeq" IS NOT NULL AND "anonymousSeq" >= 1)
    );

-- 3. Strict CHECK constraints on CampaignSettings
ALTER TABLE "CampaignSettings"
  ADD CONSTRAINT "settings_singleton_id_chk"
    CHECK ("id" = 1),
  ADD CONSTRAINT "settings_target_bounds_chk"
    CHECK ("targetAmount" IS NULL OR ("targetAmount" >= 0 AND "targetAmount" <= 1000000000)),
  ADD CONSTRAINT "settings_photo_https_chk"
    CHECK ("candidatePhotoUrl" IS NULL OR "candidatePhotoUrl" ~ '^https://');

-- 4. Immutability trigger: verified money (APPROVED) can NEVER be deleted or altered
CREATE OR REPLACE FUNCTION "enforce_contribution_financial_immutability"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'APPROVED' THEN
      RAISE EXCEPTION 'FINANCIAL_IMMUTABILITY: Approved contributions cannot be deleted (id=%)', OLD."id";
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" = 'APPROVED' THEN
      IF NEW."amount" IS DISTINCT FROM OLD."amount"
         OR NEW."paymentMethod" IS DISTINCT FROM OLD."paymentMethod"
         OR NEW."trxId" IS DISTINCT FROM OLD."trxId"
         OR NEW."senderAccount" IS DISTINCT FROM OLD."senderAccount"
         OR NEW."status" IS DISTINCT FROM OLD."status"
         OR NEW."isAnonymous" IS DISTINCT FROM OLD."isAnonymous"
         OR NEW."anonymousSeq" IS DISTINCT FROM OLD."anonymousSeq" THEN
        RAISE EXCEPTION 'FINANCIAL_IMMUTABILITY: Approved contribution fields cannot be modified (id=%)', OLD."id";
      END IF;
    ELSIF OLD."status" = 'REJECTED' THEN
      IF NEW."status" IS DISTINCT FROM OLD."status"
         OR NEW."amount" IS DISTINCT FROM OLD."amount"
         OR NEW."trxId" IS DISTINCT FROM OLD."trxId" THEN
        RAISE EXCEPTION 'FINANCIAL_IMMUTABILITY: Rejected contribution cannot be reopened or altered (id=%)', OLD."id";
      END IF;
    ELSE
      -- Even while PENDING, core submitted financial proof cannot be tampered with
      IF NEW."amount" IS DISTINCT FROM OLD."amount"
         OR NEW."paymentMethod" IS DISTINCT FROM OLD."paymentMethod"
         OR NEW."trxId" IS DISTINCT FROM OLD."trxId"
         OR NEW."senderAccount" IS DISTINCT FROM OLD."senderAccount" THEN
        RAISE EXCEPTION 'FINANCIAL_IMMUTABILITY: Submitted payment proof cannot be altered (id=%)', OLD."id";
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "trg_contribution_immutability" ON "Contribution";
CREATE TRIGGER "trg_contribution_immutability"
  BEFORE UPDATE OR DELETE ON "Contribution"
  FOR EACH ROW
  EXECUTE FUNCTION "enforce_contribution_financial_immutability"();

-- 5. Append-only AuditLog table (locked down with RLS + anti-tamper trigger)
CREATE TABLE IF NOT EXISTS "AuditLog" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "actor" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "targetId" TEXT,
  "ip" TEXT,
  "details" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog" ("createdAt" DESC);
CREATE INDEX IF NOT EXISTS "AuditLog_action_idx" ON "AuditLog" ("action");

ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "AuditLog" FROM anon, authenticated;

CREATE OR REPLACE FUNCTION "enforce_audit_log_append_only"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_IMMUTABILITY: AuditLog records are append-only and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS "trg_audit_log_append_only" ON "AuditLog";
CREATE TRIGGER "trg_audit_log_append_only"
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW
  EXECUTE FUNCTION "enforce_audit_log_append_only"();
