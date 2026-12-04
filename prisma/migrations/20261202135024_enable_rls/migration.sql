-- Lock down Supabase's auto-generated REST API (PostgREST).
-- Prisma connects as the `postgres` role, which bypasses RLS, so the app is unaffected.
-- With RLS enabled and NO policies, the `anon` / `authenticated` roles (publishable key)
-- cannot read or write these tables directly ??? protecting senderAccount, donorEmail and trxId.

ALTER TABLE "Contribution" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CampaignSettings" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "Contribution" FROM anon, authenticated;
REVOKE ALL ON TABLE "CampaignSettings" FROM anon, authenticated;
