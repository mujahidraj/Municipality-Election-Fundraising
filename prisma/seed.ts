import crypto from "crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function computeInitialSeal(fields: {
  bkashNumber: string | null;
  bkashType: string | null;
  nagadNumber: string | null;
  nagadType: string | null;
  bankDetailsBn: string | null;
  bankDetailsEn: string | null;
}): string | null {
  const secret = process.env.APP_HMAC_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (!secret || secret.length < 24) return null;
  const derived = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(secret, "utf8"),
      Buffer.from("transparent-election-fund-hkdf-salt-v1", "utf8"),
      Buffer.from("payment-accounts-seal:v1", "utf8"),
      32,
    ),
  );
  const canonical = JSON.stringify([
    fields.bkashNumber ?? "",
    fields.bkashType ?? "",
    fields.nagadNumber ?? "",
    fields.nagadType ?? "",
    fields.bankDetailsBn ?? "",
    fields.bankDetailsEn ?? "",
  ]);
  return crypto.createHmac("sha256", derived).update(canonical).digest("hex");
}

async function main() {
  const defaults = {
    candidateNameBn: "মোঃ আব্দুল করিম",
    candidateNameEn: "Md. Abdul Karim",
    designationBn: "মেয়র প্রার্থী",
    designationEn: "Mayoral Candidate",
    municipalityBn: "নমুনা পৌরসভা",
    municipalityEn: "Sample Municipality",
    candidatePhotoUrl:
      "https://ahkywvmirlbfbutzkgeb.supabase.co/storage/v1/object/public/campaign-media/candidates/candidate-1796222661146.jpg",
    targetAmount: 500000,
    showTarget: true,
    bkashNumber: "01700-000000",
    bkashType: "Personal",
    nagadNumber: "01800-000000",
    nagadType: "Personal",
    bankDetailsBn:
      "হিসাবের নাম: মোঃ আব্দুল করিম\nহিসাব নং: 1234567890123\nব্যাংক: নমুনা ব্যাংক লিমিটেড\nশাখা: প্রধান শাখা\nরাউটিং নং: 123456789",
    bankDetailsEn:
      "Account Name: Md. Abdul Karim\nAccount No: 1234567890123\nBank: Sample Bank Ltd.\nBranch: Main Branch\nRouting No: 123456789",
  };

  const saved = await prisma.campaignSettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, ...defaults },
  });

  const seal = computeInitialSeal(saved);
  if (seal) {
    await prisma.$executeRaw`
      INSERT INTO "PaymentIntegritySeal" ("id", "seal", "sealedBy", "updatedAt")
      VALUES (1, ${seal}, 'prisma-seed', NOW())
      ON CONFLICT ("id") DO UPDATE
      SET "seal" = EXCLUDED."seal", "sealedBy" = EXCLUDED."sealedBy", "updatedAt" = NOW()
    `;
    console.log("✔ PaymentIntegritySeal initialized");
  }
  console.log("✔ CampaignSettings seeded (id=1)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
