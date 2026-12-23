BEGIN;

-- CreateEnum
CREATE TYPE "GitLabEventKind" AS ENUM ('PIPELINE', 'JOB');

-- CreateTable
CREATE TABLE "GitLabEvent" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "projectId" UUID NOT NULL,
    "gitlabOrigin" VARCHAR(270) NOT NULL,
    "gitlabProjectId" BIGINT NOT NULL,
    "deliveryId" VARCHAR(128) NOT NULL,
    "payloadDigest" BYTEA NOT NULL,
    "kind" "GitLabEventKind" NOT NULL,
    "pipelineId" BIGINT NOT NULL,
    "jobId" BIGINT,
    "jobName" VARCHAR(255),
    "stage" VARCHAR(255),
    "status" VARCHAR(64) NOT NULL,
    "ref" VARCHAR(1024) NOT NULL,
    "sha" VARCHAR(64) NOT NULL,
    "signedAt" TIMESTAMPTZ(3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GitLabEvent_ids_check" CHECK ("pipelineId" > 0 AND "gitlabProjectId" > 0),
    CONSTRAINT "GitLabEvent_digest_check" CHECK (octet_length("payloadDigest") = 32),
    CONSTRAINT "GitLabEvent_fields_check" CHECK (
        ("kind" = 'JOB' AND "jobId" IS NOT NULL AND "jobId" > 0 AND "jobName" IS NOT NULL AND "stage" IS NOT NULL)
        OR ("kind" = 'PIPELINE' AND "jobId" IS NULL AND "jobName" IS NULL AND "stage" IS NULL)
    ),
    CONSTRAINT "GitLabEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GitLabEvent_projectId_receivedAt_id_idx" ON "GitLabEvent"("projectId", "receivedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GitLabEvent_delivery_key" ON "GitLabEvent"("gitlabOrigin", "gitlabProjectId", "deliveryId");

-- AddForeignKey
ALTER TABLE "GitLabEvent" ADD CONSTRAINT "GitLabEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

COMMIT;
