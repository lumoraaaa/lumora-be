-- AlterEnum
ALTER TYPE "PortfolioStatus" ADD VALUE 'PENDING_REVIEW';
ALTER TYPE "PortfolioStatus" ADD VALUE 'REJECTED';

-- CreateEnum
CREATE TYPE "TimeBlockKind" AS ENUM ('PERSONAL', 'DAY_OFF');

-- CreateEnum
CREATE TYPE "EquipmentCategory" AS ENUM ('CAMERA', 'LENS', 'LIGHTING', 'DRONE', 'OTHER');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('SHOOT_ASSIGNED', 'SHOOT_REASSIGNED', 'SHOOT_STATUS', 'SELECTION_READY', 'SELECTION_SUBMITTED', 'REVISION_REQUESTED', 'DELIVERY_READY', 'DELIVERY_APPROVED', 'DEADLINE_SOON', 'DEADLINE_OVERDUE', 'NEW_MESSAGE', 'PORTFOLIO_REVIEWED', 'PORTFOLIO_SUBMITTED');

-- CreateEnum
CREATE TYPE "ShootActivityType" AS ENUM ('BRIEF_UPDATED', 'CHECKLIST_DONE', 'PHOTOS_UPLOADED', 'PHOTO_REMOVED', 'SELECTION_SUBMITTED', 'REVISION_REQUESTED', 'REVISION_RESOLVED', 'DELIVERY_APPROVED', 'PHOTOGRAPHER_CHANGED');

-- AlterTable
ALTER TABLE "PhotographerProfile" ADD COLUMN     "headline" TEXT,
ADD COLUMN     "specialties" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "serviceAreas" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "maxShootsPerDay" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "PhotographerTimeBlock" ADD COLUMN     "kind" "TimeBlockKind" NOT NULL DEFAULT 'PERSONAL';

-- AlterTable
ALTER TABLE "Portfolio" ADD COLUMN     "coverPhotoId" UUID,
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" UUID;

-- AlterTable
ALTER TABLE "ServicePackage" ADD COLUMN     "deliveryDays" INTEGER NOT NULL DEFAULT 7;

-- AlterTable
ALTER TABLE "ShootBooking" ADD COLUMN     "deliveryDaysSnapshot" INTEGER,
ADD COLUMN     "deliveryDueAt" TIMESTAMP(3),
ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "brief" TEXT,
ADD COLUMN     "selectionSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "selectionNote" TEXT,
ADD COLUMN     "customerApprovedAt" TIMESTAMP(3),
ADD COLUMN     "dueSoonNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "overdueNotifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ShootPhoto" ADD COLUMN     "selected" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "revisionRequestedBy" UUID;

-- Backfill: existing bookings get the default 7-day delivery window.
UPDATE "ShootBooking"
SET "deliveryDaysSnapshot" = 7,
    "deliveryDueAt" = "startAt" + INTERVAL '7 days';
UPDATE "ShootBooking" b
SET "deliveredAt" = h."at"
FROM (
  SELECT "bookingId", MIN("createdAt") AS "at"
  FROM "ShootStatusHistory"
  WHERE "toStatus" = 'DELIVERED'
  GROUP BY "bookingId"
) h
WHERE h."bookingId" = b."id";
-- Profiles keep their styles as specialties.
UPDATE "PhotographerProfile" SET "specialties" = "styles";

-- CreateTable
CREATE TABLE "PhotographerEquipment" (
    "id" UUID NOT NULL,
    "photographerId" UUID NOT NULL,
    "category" "EquipmentCategory" NOT NULL,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotographerEquipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShootChecklistItem" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'PREPARE',
    "isDone" BOOLEAN NOT NULL DEFAULT false,
    "doneAt" TIMESTAMP(3),
    "doneById" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShootChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShootMessage" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShootMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShootActivity" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "actorId" UUID,
    "type" "ShootActivityType" NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShootActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link" TEXT,
    "bookingId" UUID,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PhotographerEquipment_photographerId_sortOrder_idx" ON "PhotographerEquipment"("photographerId", "sortOrder");

-- CreateIndex
CREATE INDEX "ShootBooking_photographerId_status_deliveryDueAt_idx" ON "ShootBooking"("photographerId", "status", "deliveryDueAt");

-- CreateIndex
CREATE INDEX "ShootChecklistItem_bookingId_sortOrder_idx" ON "ShootChecklistItem"("bookingId", "sortOrder");

-- CreateIndex
CREATE INDEX "ShootMessage_bookingId_createdAt_idx" ON "ShootMessage"("bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "ShootActivity_bookingId_createdAt_idx" ON "ShootActivity"("bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_createdAt_idx" ON "Notification"("userId", "readAt", "createdAt");

-- AddForeignKey
ALTER TABLE "PhotographerEquipment" ADD CONSTRAINT "PhotographerEquipment_photographerId_fkey" FOREIGN KEY ("photographerId") REFERENCES "PhotographerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootChecklistItem" ADD CONSTRAINT "ShootChecklistItem_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "ShootBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootMessage" ADD CONSTRAINT "ShootMessage_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "ShootBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootMessage" ADD CONSTRAINT "ShootMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootActivity" ADD CONSTRAINT "ShootActivity_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "ShootBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootActivity" ADD CONSTRAINT "ShootActivity_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "ShootBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
