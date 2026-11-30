-- Knowledge base and retrieval for the AI assistant (docs/ai-knowledge-base.md).
-- pgvector stores chunk embeddings; unaccent supports keyword search for
-- Vietnamese typed without diacritics.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- CreateEnum
CREATE TYPE "AiChannel" AS ENUM ('WEB', 'PLAYGROUND');

-- CreateEnum
CREATE TYPE "AiKnowledgeDocumentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'DISABLED');

-- CreateEnum
CREATE TYPE "AiKnowledgeSourceType" AS ENUM ('MANUAL', 'FAQ', 'FILE', 'WEBSITE_PAGE', 'STUDIO_SETTINGS', 'ARTICLE');

-- CreateEnum
CREATE TYPE "AiIndexStatus" AS ENUM ('NOT_INDEXED', 'PENDING', 'PROCESSING', 'INDEXED', 'FAILED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "AiRetrievalSource" AS ENUM ('CHAT', 'PLAYGROUND', 'EVAL');

-- AlterTable
ALTER TABLE "AiConversation" ADD COLUMN "channel" "AiChannel" NOT NULL DEFAULT 'WEB';

-- AlterTable
ALTER TABLE "AiSettings" ADD COLUMN "ragHybrid" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "ragMaxContextTokens" INTEGER NOT NULL DEFAULT 1800,
ADD COLUMN "ragMinScore" DOUBLE PRECISION NOT NULL DEFAULT 0.3,
ADD COLUMN "ragTopK" INTEGER NOT NULL DEFAULT 5;

-- CreateTable
CREATE TABLE "AiKnowledgeCategory" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiKnowledgeCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiKnowledgeDocument" (
    "id" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "status" "AiKnowledgeDocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "sourceType" "AiKnowledgeSourceType" NOT NULL DEFAULT 'MANUAL',
    "sourceRef" TEXT,
    "sourceUrl" TEXT,
    "sourcePublic" BOOLEAN NOT NULL DEFAULT false,
    "language" TEXT NOT NULL DEFAULT 'vi',
    "metadata" JSONB,
    "activeVersionId" UUID,
    "latestVersion" INTEGER NOT NULL DEFAULT 0,
    "indexStatus" "AiIndexStatus" NOT NULL DEFAULT 'NOT_INDEXED',
    "lastSyncedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "createdById" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiKnowledgeDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiKnowledgeDocumentVersion" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "normalizedContent" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "indexStatus" "AiIndexStatus" NOT NULL DEFAULT 'NOT_INDEXED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "embeddingModel" TEXT,
    "embeddingDims" INTEGER,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "tokenCount" INTEGER NOT NULL DEFAULT 0,
    "embeddingTokens" INTEGER NOT NULL DEFAULT 0,
    "indexedAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiKnowledgeDocumentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiKnowledgeChunk" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "headingPath" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "content" TEXT NOT NULL,
    "embeddingText" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "tokenCount" INTEGER NOT NULL,
    "embedding" vector,
    "embeddingModel" TEXT,
    "embeddingDims" INTEGER,
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiKnowledgeChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiRetrievalLog" (
    "id" UUID NOT NULL,
    "source" "AiRetrievalSource" NOT NULL,
    "conversationId" UUID,
    "query" TEXT NOT NULL,
    "searchQuery" TEXT NOT NULL,
    "categorySlug" TEXT,
    "topK" INTEGER NOT NULL,
    "minScore" DOUBLE PRECISION NOT NULL,
    "hybrid" BOOLEAN NOT NULL,
    "resultCount" INTEGER NOT NULL,
    "topScore" DOUBLE PRECISION,
    "results" JSONB NOT NULL,
    "latencyMs" INTEGER NOT NULL,
    "embeddingModel" TEXT NOT NULL,
    "embeddingTokens" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiRetrievalLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiConversation_channel_createdAt_idx" ON "AiConversation"("channel", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AiKnowledgeCategory_slug_key" ON "AiKnowledgeCategory"("slug");

-- CreateIndex
CREATE INDEX "AiKnowledgeCategory_isActive_sortOrder_idx" ON "AiKnowledgeCategory"("isActive", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "AiKnowledgeDocument_sourceRef_key" ON "AiKnowledgeDocument"("sourceRef");

-- CreateIndex
CREATE UNIQUE INDEX "AiKnowledgeDocument_activeVersionId_key" ON "AiKnowledgeDocument"("activeVersionId");

-- CreateIndex
CREATE INDEX "AiKnowledgeDocument_status_categoryId_idx" ON "AiKnowledgeDocument"("status", "categoryId");

-- CreateIndex
CREATE INDEX "AiKnowledgeDocument_indexStatus_idx" ON "AiKnowledgeDocument"("indexStatus");

-- CreateIndex
CREATE INDEX "AiKnowledgeDocument_updatedAt_idx" ON "AiKnowledgeDocument"("updatedAt");

-- CreateIndex
CREATE INDEX "AiKnowledgeDocumentVersion_indexStatus_nextAttemptAt_idx" ON "AiKnowledgeDocumentVersion"("indexStatus", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "AiKnowledgeDocumentVersion_contentHash_idx" ON "AiKnowledgeDocumentVersion"("contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "AiKnowledgeDocumentVersion_documentId_version_key" ON "AiKnowledgeDocumentVersion"("documentId", "version");

-- CreateIndex
CREATE INDEX "AiKnowledgeChunk_documentId_idx" ON "AiKnowledgeChunk"("documentId");

-- CreateIndex
CREATE INDEX "AiKnowledgeChunk_contentHash_embeddingModel_idx" ON "AiKnowledgeChunk"("contentHash", "embeddingModel");

-- CreateIndex
CREATE UNIQUE INDEX "AiKnowledgeChunk_versionId_ordinal_key" ON "AiKnowledgeChunk"("versionId", "ordinal");

-- CreateIndex
CREATE INDEX "AiRetrievalLog_source_createdAt_idx" ON "AiRetrievalLog"("source", "createdAt");

-- CreateIndex
CREATE INDEX "AiRetrievalLog_resultCount_createdAt_idx" ON "AiRetrievalLog"("resultCount", "createdAt");

-- AddForeignKey
ALTER TABLE "AiKnowledgeDocument" ADD CONSTRAINT "AiKnowledgeDocument_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "AiKnowledgeCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiKnowledgeDocument" ADD CONSTRAINT "AiKnowledgeDocument_activeVersionId_fkey" FOREIGN KEY ("activeVersionId") REFERENCES "AiKnowledgeDocumentVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiKnowledgeDocumentVersion" ADD CONSTRAINT "AiKnowledgeDocumentVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "AiKnowledgeDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiKnowledgeChunk" ADD CONSTRAINT "AiKnowledgeChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "AiKnowledgeDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiKnowledgeChunk" ADD CONSTRAINT "AiKnowledgeChunk_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "AiKnowledgeDocumentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiRetrievalLog" ADD CONSTRAINT "AiRetrievalLog_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Default categories (structure only; no business content).
INSERT INTO "AiKnowledgeCategory" ("id", "slug", "name", "description", "sortOrder", "updatedAt") VALUES
  (gen_random_uuid(), 'thong-tin-studio', 'Thông tin studio', 'Giới thiệu, địa chỉ, giờ mở cửa, khu vực phục vụ, liên hệ.', 1, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'chinh-sach-dat-lich', 'Chính sách đặt lịch', 'Điều kiện và quy trình đặt lịch.', 2, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'chinh-sach-doi-huy', 'Chính sách đổi và hủy lịch', 'Đổi lịch, hủy lịch, hoàn tiền.', 3, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'chinh-sach-thanh-toan', 'Chính sách thanh toán', 'Hình thức và thời điểm thanh toán.', 4, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'quy-trinh-chup', 'Quy trình chụp ảnh', 'Các bước trước, trong và sau buổi chụp.', 5, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'chinh-sua-ban-giao', 'Chỉnh sửa và bàn giao ảnh', 'Chọn ảnh, hậu kỳ, yêu cầu chỉnh sửa, nhận ảnh.', 6, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'chuan-bi', 'Chuẩn bị trước buổi chụp', 'Những điều nên chuẩn bị.', 7, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'trang-phuc-concept', 'Trang phục và concept', 'Tư vấn trang phục, phong cách, ý tưởng.', 8, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'cau-hoi-thuong-gap', 'Câu hỏi thường gặp', 'FAQ.', 9, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'huong-dan-khac', 'Hướng dẫn khác', 'Tài liệu hướng dẫn và bài viết khác.', 10, CURRENT_TIMESTAMP);
