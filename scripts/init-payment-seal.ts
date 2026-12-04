/**
 * Ensures `.env.local` has a 256-bit `APP_HMAC_SECRET` and seals the current
 * `CampaignSettings` (id=1) payment accounts into `PaymentIntegritySeal`.
 */
import Module from "module";

const origLoad = (Module as unknown as { _load: (...args: unknown[]) => unknown })._load;
(Module as unknown as { _load: (req: string, ...rest: unknown[]) => unknown })._load = function (
  req: string,
  ...rest: unknown[]
) {
  if (req === "server-only") return {};
  return origLoad.call(this, req, ...rest);
};

import fs from "fs";
import crypto from "crypto";
import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";

const envPath = ".env.local";
if (fs.existsSync(envPath)) {
  const content = fs.readFileSync(envPath, "utf8");
  if (!/^APP_HMAC_SECRET=/m.test(content)) {
    const secret = crypto.randomBytes(32).toString("hex");
    fs.appendFileSync(envPath, `\n# 256-bit cryptographic master key for HMAC seals\nAPP_HMAC_SECRET="${secret}"\n`);
    console.log("✔ Generated 256-bit APP_HMAC_SECRET in .env.local");
  }
}

config({ path: envPath });

async function main() {
  const { computePaymentAccountsSeal } = await import("../src/lib/security");
  const prisma = new PrismaClient();
  const s = await prisma.campaignSettings.findUniqueOrThrow({ where: { id: 1 } });

  const seal = computePaymentAccountsSeal({
    bkashNumber: s.bkashNumber,
    bkashType: s.bkashType,
    nagadNumber: s.nagadNumber,
    nagadType: s.nagadType,
    bankDetailsBn: s.bankDetailsBn,
    bankDetailsEn: s.bankDetailsEn,
  });

  await prisma.$executeRaw`
    INSERT INTO "PaymentIntegritySeal" ("id", "seal", "sealedBy", "updatedAt")
    VALUES (1, ${seal}, 'system-bootstrap', NOW())
    ON CONFLICT ("id") DO UPDATE
    SET "seal" = EXCLUDED."seal", "sealedBy" = EXCLUDED."sealedBy", "updatedAt" = NOW()
  `;

  await prisma.$disconnect();
  console.log(`✔ Sealed CampaignSettings payment accounts (${seal.slice(0, 12)}…)`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
