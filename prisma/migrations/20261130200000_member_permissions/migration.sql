-- CreateEnum
CREATE TYPE "MemberAuditAction" AS ENUM ('INVITED', 'INVITE_RESENT', 'INVITE_CANCELLED', 'ROLE_CHANGED', 'SUSPENDED', 'REACTIVATED', 'SESSIONS_REVOKED');

-- CreateTable
CREATE TABLE "MemberAuditEvent" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "targetId" UUID,
    "targetEmail" TEXT NOT NULL,
    "targetName" TEXT NOT NULL,
    "action" "MemberAuditAction" NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemberAuditEvent_targetId_createdAt_idx" ON "MemberAuditEvent"("targetId", "createdAt");

-- CreateIndex
CREATE INDEX "MemberAuditEvent_createdAt_idx" ON "MemberAuditEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "MemberAuditEvent" ADD CONSTRAINT "MemberAuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberAuditEvent" ADD CONSTRAINT "MemberAuditEvent_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
