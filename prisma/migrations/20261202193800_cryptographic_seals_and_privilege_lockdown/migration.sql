-- ============================================================================
-- Pass-4 Cryptographic Seals & PostgreSQL Privilege Lockdown Migration
-- 1. PaymentIntegritySeal singleton table (HMAC-SHA256 guard against direct DB tampering)
-- 2. AuditLog cryptographic hash-chain columns (seq, detailsText, prevHash, entryHash)
-- 3. Complete revocation of anon/authenticated privileges on all public tables,
--    sequences, functions, and future default privileges
-- ============================================================================

-- 1. PaymentIntegritySeal singleton table
CREATE TABLE IF NOT EXISTS "PaymentIntegritySeal" (
  "id" INTEGER NOT NULL PRIMARY KEY DEFAULT 1 CHECK ("id" = 1),
  "seal" TEXT NOT NULL CHECK ("seal" ~ '^[a-f0-9]{64}$'),
  "sealedBy" TEXT NOT NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE "PaymentIntegritySeal" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "PaymentIntegritySeal" FROM anon, authenticated;

-- 2. Add cryptographic hash-chain columns to AuditLog (DDL does not touch existing rows)
ALTER TABLE "AuditLog"
  ADD COLUMN IF NOT EXISTS "seq" BIGSERIAL,
  ADD COLUMN IF NOT EXISTS "detailsText" TEXT,
  ADD COLUMN IF NOT EXISTS "prevHash" TEXT,
  ADD COLUMN IF NOT EXISTS "entryHash" TEXT;

CREATE INDEX IF NOT EXISTS "AuditLog_seq_idx" ON "AuditLog" ("seq" DESC);

-- 3. Complete PostgreSQL public schema privilege lockdown (tables, sequences, functions, defaults)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
