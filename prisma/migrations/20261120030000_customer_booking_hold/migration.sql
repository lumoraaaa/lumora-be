-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ShootStatus" ADD VALUE 'PENDING_DEPOSIT';
ALTER TYPE "ShootStatus" ADD VALUE 'DEPOSIT_PAID';
ALTER TYPE "ShootStatus" ADD VALUE 'CONFIRMED';
ALTER TYPE "ShootStatus" ADD VALUE 'PHOTO_SELECTION';
ALTER TYPE "ShootStatus" ADD VALUE 'EXPIRED';
ALTER TYPE "ShootStatus" ADD VALUE 'RESCHEDULE_REQUESTED';

-- AlterTable
ALTER TABLE "ShootBooking" ADD COLUMN     "bookingBufferSnapshotMinutes" INTEGER,
ADD COLUMN     "cancellationPolicySnapshot" TEXT,
ADD COLUMN     "code" TEXT,
ADD COLUMN     "customerId" UUID,
ADD COLUMN     "deliveredPhotoSnapshotCount" INTEGER,
ADD COLUMN     "depositPercentSnapshot" INTEGER,
ADD COLUMN     "depositPolicySnapshot" TEXT,
ADD COLUMN     "depositSnapshotVnd" INTEGER,
ADD COLUMN     "durationSnapshotMinutes" INTEGER,
ADD COLUMN     "editedPhotoSnapshotCount" INTEGER,
ADD COLUMN     "holdExpiresAt" TIMESTAMP(3),
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "packageNameSnapshot" TEXT,
ADD COLUMN     "priceSnapshotVnd" INTEGER,
ADD COLUMN     "requestHash" TEXT,
ADD COLUMN     "reschedulePolicySnapshot" TEXT;

-- AlterTable
ALTER TABLE "ShootStatusHistory" ALTER COLUMN "actorId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ResourceHold" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "resourceKey" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResourceHold_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResourceHold_bookingId_key" ON "ResourceHold"("bookingId");

-- CreateIndex
CREATE INDEX "ResourceHold_resourceKey_expiresAt_releasedAt_idx" ON "ResourceHold"("resourceKey", "expiresAt", "releasedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShootBooking_code_key" ON "ShootBooking"("code");

-- CreateIndex
CREATE INDEX "ShootBooking_status_holdExpiresAt_idx" ON "ShootBooking"("status", "holdExpiresAt");

-- CreateIndex
CREATE INDEX "ShootBooking_customerId_createdAt_idx" ON "ShootBooking"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShootBooking_customerId_idempotencyKey_key" ON "ShootBooking"("customerId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "ShootBooking" ADD CONSTRAINT "ShootBooking_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceHold" ADD CONSTRAINT "ResourceHold_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "ShootBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Guard overlapping holds even when concurrent requests reach different app instances.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "ResourceHold"
  ADD CONSTRAINT "ResourceHold_valid_interval" CHECK ("startAt" < "endAt"),
  ADD CONSTRAINT "ResourceHold_no_overlap" EXCLUDE USING gist (
    "resourceKey" WITH =,
    tsrange("startAt", "endAt", '[)') WITH &&
  ) WHERE ("releasedAt" IS NULL);
