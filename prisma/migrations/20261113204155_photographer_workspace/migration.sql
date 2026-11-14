-- CreateEnum
CREATE TYPE "ShootStatus" AS ENUM ('ASSIGNED', 'IN_PROGRESS', 'SHOT', 'EDITING', 'DELIVERED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ShootPhotoKind" AS ENUM ('PREVIEW', 'FINAL');

-- CreateEnum
CREATE TYPE "ShootPhotoStatus" AS ENUM ('PENDING', 'READY');

-- CreateTable
CREATE TABLE "PhotographerWeeklyHours" (
    "id" UUID NOT NULL,
    "photographerId" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,

    CONSTRAINT "PhotographerWeeklyHours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhotographerTimeBlock" (
    "id" UUID NOT NULL,
    "photographerId" UUID NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotographerTimeBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShootBooking" (
    "id" UUID NOT NULL,
    "photographerId" UUID NOT NULL,
    "packageId" UUID,
    "createdById" UUID NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerEmail" TEXT,
    "location" TEXT NOT NULL,
    "note" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "status" "ShootStatus" NOT NULL DEFAULT 'ASSIGNED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShootBooking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShootStatusHistory" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "fromStatus" "ShootStatus",
    "toStatus" "ShootStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShootStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShootPhoto" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "uploaderUserId" UUID NOT NULL,
    "objectKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "kind" "ShootPhotoKind" NOT NULL,
    "status" "ShootPhotoStatus" NOT NULL DEFAULT 'PENDING',
    "uploadExpiresAt" TIMESTAMP(3) NOT NULL,
    "revisionNote" TEXT,
    "revisionDoneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShootPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PhotographerWeeklyHours_photographerId_weekday_idx" ON "PhotographerWeeklyHours"("photographerId", "weekday");

-- CreateIndex
CREATE INDEX "PhotographerTimeBlock_photographerId_startAt_endAt_idx" ON "PhotographerTimeBlock"("photographerId", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "ShootBooking_photographerId_startAt_endAt_idx" ON "ShootBooking"("photographerId", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "ShootBooking_status_startAt_idx" ON "ShootBooking"("status", "startAt");

-- CreateIndex
CREATE INDEX "ShootStatusHistory_bookingId_createdAt_idx" ON "ShootStatusHistory"("bookingId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShootPhoto_objectKey_key" ON "ShootPhoto"("objectKey");

-- CreateIndex
CREATE INDEX "ShootPhoto_bookingId_status_kind_idx" ON "ShootPhoto"("bookingId", "status", "kind");

-- AddForeignKey
ALTER TABLE "PhotographerWeeklyHours" ADD CONSTRAINT "PhotographerWeeklyHours_photographerId_fkey" FOREIGN KEY ("photographerId") REFERENCES "PhotographerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotographerTimeBlock" ADD CONSTRAINT "PhotographerTimeBlock_photographerId_fkey" FOREIGN KEY ("photographerId") REFERENCES "PhotographerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootBooking" ADD CONSTRAINT "ShootBooking_photographerId_fkey" FOREIGN KEY ("photographerId") REFERENCES "PhotographerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootBooking" ADD CONSTRAINT "ShootBooking_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "ServicePackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootBooking" ADD CONSTRAINT "ShootBooking_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootStatusHistory" ADD CONSTRAINT "ShootStatusHistory_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "ShootBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootPhoto" ADD CONSTRAINT "ShootPhoto_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "ShootBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
