-- CreateEnum
CREATE TYPE "RescheduleRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED');

-- AlterTable
ALTER TABLE "ShootBooking" ADD COLUMN     "rescheduleCutoffHoursSnapshot" INTEGER;

-- AlterTable
ALTER TABLE "StudioSettings" ADD COLUMN     "rescheduleCutoffHours" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "BookingRescheduleRequest" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "previousStatus" "ShootStatus" NOT NULL,
    "requestedStartAt" TIMESTAMP(3) NOT NULL,
    "requestedEndAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "RescheduleRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decisionReason" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingRescheduleRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BookingRescheduleRequest_bookingId_status_createdAt_idx" ON "BookingRescheduleRequest"("bookingId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "BookingRescheduleRequest" ADD CONSTRAINT "BookingRescheduleRequest_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "ShootBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
