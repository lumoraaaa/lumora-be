-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'SEPAY';

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'COMPLETED');

-- CreateEnum
CREATE TYPE "CancellationInitiator" AS ENUM ('CUSTOMER', 'STUDIO');

-- CreateEnum
CREATE TYPE "BankTransactionOutcome" AS ENUM ('MATCHED_PAYMENT', 'MATCHED_REFUND', 'NEEDS_REVIEW', 'UNMATCHED', 'IGNORED');

-- AlterTable
ALTER TABLE "StudioSettings" ADD COLUMN     "cancellationTiers" JSONB;

-- AlterTable
ALTER TABLE "ShootBooking" ADD COLUMN     "cancellationTiersSnapshot" JSONB,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledBy" "CancellationInitiator",
ADD COLUMN     "cancellationReason" TEXT,
ADD COLUMN     "cancellationRefundPercent" INTEGER,
ADD COLUMN     "cancellationFeeVnd" INTEGER,
ADD COLUMN     "cancellationRefundVnd" INTEGER;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "providerReference" TEXT;

-- AlterTable: existing refunds were recorded after the money was returned.
ALTER TABLE "Refund" ADD COLUMN     "status" "RefundStatus" NOT NULL DEFAULT 'COMPLETED',
ADD COLUMN     "transferCode" TEXT,
ADD COLUMN     "recipientBankCode" TEXT,
ADD COLUMN     "recipientAccountNumber" TEXT,
ADD COLUMN     "recipientAccountName" TEXT,
ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "evidenceReference" DROP NOT NULL,
ALTER COLUMN "recordedById" DROP NOT NULL;
UPDATE "Refund" SET "completedAt" = "createdAt" WHERE "completedAt" IS NULL;
ALTER TABLE "Refund" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "BankTransaction" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'SEPAY',
    "providerTxnId" TEXT NOT NULL,
    "gateway" TEXT,
    "accountNumber" TEXT,
    "subAccount" TEXT,
    "transactionDate" TEXT,
    "transferType" TEXT NOT NULL,
    "amountVnd" BIGINT NOT NULL,
    "code" TEXT,
    "content" TEXT NOT NULL,
    "referenceCode" TEXT,
    "payload" JSONB NOT NULL,
    "outcome" "BankTransactionOutcome" NOT NULL,
    "note" TEXT,
    "paymentId" UUID,
    "refundId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Payment_providerReference_key" ON "Payment"("providerReference");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_transferCode_key" ON "Refund"("transferCode");

-- CreateIndex
CREATE INDEX "Refund_status_createdAt_idx" ON "Refund"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BankTransaction_provider_providerTxnId_key" ON "BankTransaction"("provider", "providerTxnId");

-- CreateIndex
CREATE INDEX "BankTransaction_outcome_createdAt_idx" ON "BankTransaction"("outcome", "createdAt");

-- CreateIndex
CREATE INDEX "BankTransaction_paymentId_idx" ON "BankTransaction"("paymentId");

-- CreateIndex
CREATE INDEX "BankTransaction_refundId_idx" ON "BankTransaction"("refundId");

-- AddForeignKey
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
