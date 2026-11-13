-- CreateEnum
CREATE TYPE "PortfolioStatus" AS ENUM ('DRAFT', 'APPROVED', 'HIDDEN');

-- CreateEnum
CREATE TYPE "PortfolioPhotoStatus" AS ENUM ('PENDING', 'READY');

-- CreateTable
CREATE TABLE "Portfolio" (
    "id" UUID NOT NULL,
    "photographerId" UUID,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "PortfolioStatus" NOT NULL DEFAULT 'DRAFT',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Portfolio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PortfolioPhoto" (
    "id" UUID NOT NULL,
    "portfolioId" UUID NOT NULL,
    "uploaderUserId" UUID NOT NULL,
    "objectKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "alt" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "status" "PortfolioPhotoStatus" NOT NULL DEFAULT 'PENDING',
    "uploadExpiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PortfolioPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Portfolio_slug_key" ON "Portfolio"("slug");

-- CreateIndex
CREATE INDEX "Portfolio_status_sortOrder_createdAt_idx" ON "Portfolio"("status", "sortOrder", "createdAt");

-- CreateIndex
CREATE INDEX "Portfolio_photographerId_status_idx" ON "Portfolio"("photographerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PortfolioPhoto_objectKey_key" ON "PortfolioPhoto"("objectKey");

-- CreateIndex
CREATE INDEX "PortfolioPhoto_portfolioId_status_sortOrder_idx" ON "PortfolioPhoto"("portfolioId", "status", "sortOrder");

-- AddForeignKey
ALTER TABLE "Portfolio" ADD CONSTRAINT "Portfolio_photographerId_fkey" FOREIGN KEY ("photographerId") REFERENCES "PhotographerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortfolioPhoto" ADD CONSTRAINT "PortfolioPhoto_portfolioId_fkey" FOREIGN KEY ("portfolioId") REFERENCES "Portfolio"("id") ON DELETE CASCADE ON UPDATE CASCADE;
