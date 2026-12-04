-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('BKASH', 'NAGAD', 'BANK', 'CASH');

-- CreateEnum
CREATE TYPE "ContributionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "Contribution" (
    "id" TEXT NOT NULL,
    "paymentMethod" "PaymentMethod" NOT NULL,
    "senderAccount" TEXT,
    "trxId" TEXT,
    "trxIdLast4" TEXT,
    "amount" INTEGER NOT NULL,
    "donorName" TEXT NOT NULL,
    "donorEmail" TEXT,
    "isAnonymous" BOOLEAN NOT NULL DEFAULT false,
    "anonymousSeq" INTEGER,
    "status" "ContributionStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" TIMESTAMP(3),
    "verifiedBy" TEXT,

    CONSTRAINT "Contribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "candidateNameBn" TEXT NOT NULL,
    "candidateNameEn" TEXT NOT NULL,
    "designationBn" TEXT NOT NULL,
    "designationEn" TEXT NOT NULL,
    "municipalityBn" TEXT NOT NULL,
    "municipalityEn" TEXT NOT NULL,
    "candidatePhotoUrl" TEXT,
    "targetAmount" INTEGER,
    "showTarget" BOOLEAN NOT NULL DEFAULT false,
    "bkashNumber" TEXT,
    "bkashType" TEXT,
    "nagadNumber" TEXT,
    "nagadType" TEXT,
    "bankDetailsBn" TEXT,
    "bankDetailsEn" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Contribution_trxId_key" ON "Contribution"("trxId");

-- CreateIndex
CREATE UNIQUE INDEX "Contribution_anonymousSeq_key" ON "Contribution"("anonymousSeq");

-- CreateIndex
CREATE INDEX "Contribution_status_idx" ON "Contribution"("status");

-- CreateIndex
CREATE INDEX "Contribution_trxIdLast4_idx" ON "Contribution"("trxIdLast4");

-- CreateIndex
CREATE INDEX "Contribution_verifiedAt_idx" ON "Contribution"("verifiedAt");
