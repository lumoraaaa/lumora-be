-- CreateEnum
CREATE TYPE "AiScopeStrictness" AS ENUM ('FREE', 'FLEXIBLE', 'BALANCED', 'STRICT');

-- AlterTable
ALTER TABLE "AiSettings" ADD COLUMN "scopeStrictness" "AiScopeStrictness" NOT NULL DEFAULT 'BALANCED';
