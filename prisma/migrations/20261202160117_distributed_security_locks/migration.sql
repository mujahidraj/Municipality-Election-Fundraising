-- ============================================================================
-- Distributed Security Locks Migration
-- 1. Single-use form token nonces (blocks formToken replay attacks across instances)
-- 2. Distributed rate-limit table (persists brute-force & spam lockouts across restarts/serverless)
-- 3. Strict Supabase Storage origin check on CampaignSettings.candidatePhotoUrl
-- ============================================================================

CREATE TABLE IF NOT EXISTS "UsedFormNonce" (
  "nonce" TEXT NOT NULL PRIMARY KEY,
  "expiresAt" TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS "UsedFormNonce_expiresAt_idx" ON "UsedFormNonce" ("expiresAt");

ALTER TABLE "UsedFormNonce" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "UsedFormNonce" FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS "SecurityRateLimit" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "hits" INTEGER NOT NULL DEFAULT 1 CHECK ("hits" >= 0),
  "resetAt" TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS "SecurityRateLimit_resetAt_idx" ON "SecurityRateLimit" ("resetAt");

ALTER TABLE "SecurityRateLimit" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "SecurityRateLimit" FROM anon, authenticated;

-- Tighten candidatePhotoUrl at the DB engine level to ONLY allow Supabase Storage campaign-media public URLs
ALTER TABLE "CampaignSettings" DROP CONSTRAINT IF EXISTS "settings_photo_https_chk";
ALTER TABLE "CampaignSettings"
  ADD CONSTRAINT "settings_photo_supabase_chk"
  CHECK (
    "candidatePhotoUrl" IS NULL
    OR "candidatePhotoUrl" ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/campaign-media/[A-Za-z0-9/_.-]+$'
  );
