-- ============================================================================
-- Pass-5 Red-Team Database Hardening Migration
-- 1. Pin `SET search_path = pg_catalog, public` on all PL/pgSQL trigger functions
-- 2. Freeze ALL columns (including verifiedAt, verifiedBy, donorName, createdAt) on APPROVED/REJECTED rows
-- 3. Add statement-level `BEFORE TRUNCATE` triggers on Contribution & AuditLog
--    (closes PostgreSQL's FOR EACH ROW trigger bypass via TRUNCATE TABLE!)
-- 4. Add strict column length/character CHECK constraints on Contribution
-- ============================================================================

-- 1 & 2. Hardened Contribution immutability function (pinned search_path + complete column freeze + TRUNCATE block)
CREATE OR REPLACE FUNCTION "enforce_contribution_financial_immutability"()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'FINANCIAL_IMMUTABILITY: Contribution table cannot be truncated';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'APPROVED' THEN
      RAISE EXCEPTION 'FINANCIAL_IMMUTABILITY: Approved contributions cannot be deleted (id=%)', OLD."id";
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" = 'APPROVED' THEN
      -- Freeze EVERY single column once APPROVED (protects money totals, ledger names, & HMAC receipt codes)
      IF NEW."amount" IS DISTINCT FROM OLD."amount"
         OR NEW."paymentMethod" IS DISTINCT FROM OLD."paymentMethod"
         OR NEW."trxId" IS DISTINCT FROM OLD."trxId"
         OR NEW."trxIdLast4" IS DISTINCT FROM OLD."trxIdLast4"
         OR NEW."senderAccount" IS DISTINCT FROM OLD."senderAccount"
         OR NEW."donorName" IS DISTINCT FROM OLD."donorName"
         OR NEW."donorEmail" IS DISTINCT FROM OLD."donorEmail"
         OR NEW."isAnonymous" IS DISTINCT FROM OLD."isAnonymous"
         OR NEW."anonymousSeq" IS DISTINCT FROM OLD."anonymousSeq"
         OR NEW."status" IS DISTINCT FROM OLD."status"
         OR NEW."note" IS DISTINCT FROM OLD."note"
         OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
         OR NEW."verifiedAt" IS DISTINCT FROM OLD."verifiedAt"
         OR NEW."verifiedBy" IS DISTINCT FROM OLD."verifiedBy" THEN
        RAISE EXCEPTION 'FINANCIAL_IMMUTABILITY: Approved contribution record is completely frozen (id=%)', OLD."id";
      END IF;
    ELSIF OLD."status" = 'REJECTED' THEN
      IF NEW."status" IS DISTINCT FROM OLD."status"
         OR NEW."amount" IS DISTINCT FROM OLD."amount"
         OR NEW."paymentMethod" IS DISTINCT FROM OLD."paymentMethod"
         OR NEW."trxId" IS DISTINCT FROM OLD."trxId"
         OR NEW."senderAccount" IS DISTINCT FROM OLD."senderAccount"
         OR NEW."donorName" IS DISTINCT FROM OLD."donorName"
         OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
         OR NEW."verifiedAt" IS DISTINCT FROM OLD."verifiedAt"
         OR NEW."verifiedBy" IS DISTINCT FROM OLD."verifiedBy" THEN
        RAISE EXCEPTION 'FINANCIAL_IMMUTABILITY: Rejected contribution record is frozen (id=%)', OLD."id";
      END IF;
    ELSE
      -- While PENDING, only status, anonymousSeq, verifiedAt, verifiedBy, and note may transition
      IF NEW."amount" IS DISTINCT FROM OLD."amount"
         OR NEW."paymentMethod" IS DISTINCT FROM OLD."paymentMethod"
         OR NEW."trxId" IS DISTINCT FROM OLD."trxId"
         OR NEW."trxIdLast4" IS DISTINCT FROM OLD."trxIdLast4"
         OR NEW."senderAccount" IS DISTINCT FROM OLD."senderAccount"
         OR NEW."donorName" IS DISTINCT FROM OLD."donorName"
         OR NEW."donorEmail" IS DISTINCT FROM OLD."donorEmail"
         OR NEW."isAnonymous" IS DISTINCT FROM OLD."isAnonymous"
         OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
        RAISE EXCEPTION 'FINANCIAL_IMMUTABILITY: Submitted payment proof cannot be altered (id=%)', OLD."id";
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "trg_contribution_no_truncate" ON "Contribution";
CREATE TRIGGER "trg_contribution_no_truncate"
  BEFORE TRUNCATE ON "Contribution"
  FOR EACH STATEMENT
  EXECUTE FUNCTION "enforce_contribution_financial_immutability"();

-- 3. Hardened AuditLog append-only function (pinned search_path + BEFORE TRUNCATE statement trigger)
CREATE OR REPLACE FUNCTION "enforce_audit_log_append_only"()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_IMMUTABILITY: AuditLog is strictly append-only (operation % forbidden)', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS "trg_audit_log_no_truncate" ON "AuditLog";
CREATE TRIGGER "trg_audit_log_no_truncate"
  BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT
  EXECUTE FUNCTION "enforce_audit_log_append_only"();

-- 4. Additional field-bound CHECK constraints on Contribution
ALTER TABLE "Contribution"
  ADD CONSTRAINT "contribution_name_bounds_chk"
    CHECK (char_length("donorName") BETWEEN 2 AND 80 AND "donorName" !~ '[<>]'),
  ADD CONSTRAINT "contribution_email_bounds_chk"
    CHECK ("donorEmail" IS NULL OR (char_length("donorEmail") <= 120 AND "donorEmail" !~ '[\r\n<>]')),
  ADD CONSTRAINT "contribution_note_bounds_chk"
    CHECK ("note" IS NULL OR (char_length("note") <= 500 AND "note" !~ '[<>]'));

-- Revoke execute on updated functions from public/anon/authenticated
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;
