BEGIN;

-- CreateEnum
CREATE TYPE "CorrelationStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED');

-- AlterTable
ALTER TABLE "Evidence" ADD COLUMN "gitLabEventId" UUID;

-- CreateTable
CREATE TABLE "CorrelationRun" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "incidentId" UUID NOT NULL,
    "correlationId" UUID NOT NULL,
    "status" "CorrelationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextDispatchAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    "report" JSONB,

    CONSTRAINT "CorrelationRun_result_check" CHECK (
        ("status" = 'PENDING' AND "finishedAt" IS NULL AND "report" IS NULL)
        OR ("status" = 'COMPLETED' AND "finishedAt" IS NOT NULL AND "report" IS NOT NULL AND jsonb_typeof("report") = 'object')
        OR ("status" = 'FAILED' AND "finishedAt" IS NOT NULL AND "report" IS NULL)
    ),
    CONSTRAINT "CorrelationRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CorrelationRun_status_nextDispatchAt_id_idx" ON "CorrelationRun"("status", "nextDispatchAt", "id");

-- CreateIndex
CREATE INDEX "CorrelationRun_incidentId_createdAt_id_idx" ON "CorrelationRun"("incidentId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Evidence_gitLabEventId_idx" ON "Evidence"("gitLabEventId");

-- CreateIndex
CREATE UNIQUE INDEX "Evidence_incidentId_gitLabEventId_key" ON "Evidence"("incidentId", "gitLabEventId");

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_gitLabEventId_fkey" FOREIGN KEY ("gitLabEventId") REFERENCES "GitLabEvent"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CorrelationRun" ADD CONSTRAINT "CorrelationRun_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "Incident"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
