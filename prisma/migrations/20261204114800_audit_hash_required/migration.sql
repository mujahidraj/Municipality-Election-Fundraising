-- Require cryptographic prevHash, entryHash, and detailsText on every new AuditLog row
-- (`NOT VALID` preserves grandfathered pre-chain historical rows while strictly enforcing on all new INSERTs)
ALTER TABLE "AuditLog"
  ADD CONSTRAINT "audit_hash_required_chk"
  CHECK (
    "prevHash" IS NOT NULL
    AND "entryHash" IS NOT NULL
    AND "entryHash" ~ '^[a-f0-9]{64}$'
    AND "detailsText" IS NOT NULL
  ) NOT VALID;
