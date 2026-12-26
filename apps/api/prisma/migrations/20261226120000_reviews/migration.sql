BEGIN;

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "Recommendation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "correlationRunId" UUID NOT NULL,
    "investigationId" UUID,
    "proposal" VARCHAR(1000) NOT NULL,
    "evidenceIds" UUID[],
    "proposedBy" VARCHAR(120) NOT NULL,
    "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedBy" VARCHAR(120),
    "reason" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Recommendation_review_check" CHECK (
      ("status"='PENDING' AND "reviewedAt" IS NULL AND "reviewedBy" IS NULL AND "reason" IS NULL)
      OR ("status" IN ('APPROVED','REJECTED') AND "reviewedAt" IS NOT NULL AND "reviewedBy" IS NOT NULL
          AND "reviewedBy" <> "proposedBy" AND "reason" IS NOT NULL AND btrim("reason") <> '')
    ),
    CONSTRAINT "Recommendation_evidence_check" CHECK ("evidenceIds" IS NOT NULL AND cardinality("evidenceIds") BETWEEN 1 AND 6),
    CONSTRAINT "Recommendation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Recommendation_correlationRunId_createdAt_id_idx" ON "Recommendation"("correlationRunId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Recommendation_investigationId_idx" ON "Recommendation"("investigationId");

-- AddForeignKey
ALTER TABLE "Recommendation" ADD CONSTRAINT "Recommendation_correlationRunId_fkey" FOREIGN KEY ("correlationRunId") REFERENCES "CorrelationRun"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Recommendation" ADD CONSTRAINT "Recommendation_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "Investigation"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
