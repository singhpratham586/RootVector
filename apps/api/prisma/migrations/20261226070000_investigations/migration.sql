BEGIN;

-- CreateEnum
CREATE TYPE "InvestigationStatus" AS ENUM ('RUNNING', 'COMPLETED', 'INSUFFICIENT_EVIDENCE', 'FAILED');

-- CreateTable
CREATE TABLE "Investigation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "correlationRunId" UUID NOT NULL,
    "correlationId" UUID NOT NULL,
    "status" "InvestigationStatus" NOT NULL DEFAULT 'RUNNING',
    "model" VARCHAR(80),
    "policyVersion" INTEGER NOT NULL DEFAULT 1,
    "context" JSONB NOT NULL,
    "result" JSONB,
    "failureCode" VARCHAR(64),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Investigation_input_check" CHECK (
        "policyVersion" > 0 AND jsonb_typeof("context") = 'object'
    ),
    CONSTRAINT "Investigation_result_check" CHECK (
        ("status" = 'RUNNING' AND "model" IS NOT NULL AND "finishedAt" IS NULL AND "result" IS NULL AND "failureCode" IS NULL)
        OR ("status" = 'FAILED' AND "model" IS NOT NULL AND "finishedAt" IS NOT NULL AND "result" IS NULL AND "failureCode" IS NOT NULL)
        OR ("status" IN ('COMPLETED', 'INSUFFICIENT_EVIDENCE') AND "finishedAt" IS NOT NULL
            AND "failureCode" IS NULL AND "result" IS NOT NULL AND jsonb_typeof("result") = 'object'
            AND ("model" IS NOT NULL OR "status" = 'INSUFFICIENT_EVIDENCE'))
    ),
    CONSTRAINT "Investigation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Investigation_correlationRunId_key" ON "Investigation"("correlationRunId");

-- AddForeignKey
ALTER TABLE "Investigation" ADD CONSTRAINT "Investigation_correlationRunId_fkey" FOREIGN KEY ("correlationRunId") REFERENCES "CorrelationRun"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
