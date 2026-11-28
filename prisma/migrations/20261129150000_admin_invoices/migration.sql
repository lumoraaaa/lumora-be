CREATE TYPE "InvoiceStatus" AS ENUM ('ISSUED', 'VOID');

CREATE TABLE "Invoice" (
  "id" UUID NOT NULL,
  "sequence" SERIAL NOT NULL,
  "bookingId" UUID NOT NULL,
  "status" "InvoiceStatus" NOT NULL DEFAULT 'ISSUED',
  "customerName" TEXT NOT NULL,
  "customerEmail" TEXT,
  "customerPhone" TEXT,
  "studioName" TEXT NOT NULL,
  "studioAddress" TEXT,
  "studioEmail" TEXT,
  "studioPhone" TEXT,
  "items" JSONB NOT NULL,
  "totalVnd" INTEGER NOT NULL,
  "receivedAtIssueVnd" INTEGER NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "issuedById" UUID NOT NULL,
  "voidedAt" TIMESTAMP(3),
  "voidReason" TEXT,
  "voidedById" UUID,
  CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Invoice_sequence_key" ON "Invoice"("sequence");
CREATE UNIQUE INDEX "Invoice_bookingId_key" ON "Invoice"("bookingId");
CREATE INDEX "Invoice_status_issuedAt_idx" ON "Invoice"("status", "issuedAt");
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "ShootBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
