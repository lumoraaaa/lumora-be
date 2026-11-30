ALTER TABLE "StudioSettings" ADD COLUMN "websiteNavigation" JSONB;
ALTER TABLE "StudioSettings" ADD COLUMN "websiteFooterLinks" JSONB;
ALTER TABLE "StudioSettings" ADD COLUMN "websiteFooterTagline" TEXT;
ALTER TABLE "StudioSettings" ADD COLUMN "websiteFooterNote" TEXT;
ALTER TABLE "StudioSettings" ADD COLUMN "websiteLogoMediaId" UUID;

CREATE TABLE "WebsitePage" (
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "draft" JSONB NOT NULL,
  "published" JSONB NOT NULL,
  "draftVersion" INTEGER NOT NULL DEFAULT 1,
  "publishedVersion" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WebsitePage_pkey" PRIMARY KEY ("slug")
);

CREATE TABLE "WebsitePageRevision" (
  "id" UUID NOT NULL,
  "pageSlug" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "note" TEXT,
  "publishedBy" UUID,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WebsitePageRevision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WebsitePageRevision_pageSlug_version_key" ON "WebsitePageRevision"("pageSlug", "version");
CREATE INDEX "WebsitePageRevision_pageSlug_publishedAt_idx" ON "WebsitePageRevision"("pageSlug", "publishedAt");
ALTER TABLE "WebsitePageRevision" ADD CONSTRAINT "WebsitePageRevision_pageSlug_fkey" FOREIGN KEY ("pageSlug") REFERENCES "WebsitePage"("slug") ON DELETE RESTRICT ON UPDATE CASCADE;
