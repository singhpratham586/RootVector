BEGIN;

CREATE TYPE "IncidentSeverity" AS ENUM ('SEV1', 'SEV2', 'SEV3', 'SEV4');
CREATE TYPE "IncidentStatus" AS ENUM ('DETECTED', 'INVESTIGATING', 'AWAITING_REVIEW', 'RESOLVED', 'CLOSED');
CREATE TYPE "IncidentSource" AS ENUM ('MANUAL', 'GITLAB', 'APPLICATION', 'SIMULATOR');
CREATE TYPE "EvidenceType" AS ENUM ('LOG', 'METRIC', 'DEPLOYMENT', 'COMMIT', 'PIPELINE', 'CONFIGURATION', 'OTHER');
CREATE TYPE "AuditActorType" AS ENUM ('SYSTEM', 'USER', 'AGENT');

CREATE TABLE "Project" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Incident" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "projectId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "severity" "IncidentSeverity" NOT NULL,
    "status" "IncidentStatus" NOT NULL DEFAULT 'DETECTED',
    "source" "IncidentSource" NOT NULL DEFAULT 'MANUAL',
    "detectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "Incident_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Incident_resolution_check" CHECK (
        ("status" IN ('RESOLVED', 'CLOSED')) = ("resolvedAt" IS NOT NULL)
    ),
    CONSTRAINT "Incident_projectId_fkey" FOREIGN KEY ("projectId")
        REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "Evidence" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "incidentId" UUID NOT NULL,
    "type" "EvidenceType" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "content" TEXT NOT NULL,
    "source" VARCHAR(120) NOT NULL,
    "externalReference" VARCHAR(500),
    "metadata" JSONB,
    "observedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Evidence_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Evidence_incidentId_fkey" FOREIGN KEY ("incidentId")
        REFERENCES "Incident"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "incidentId" UUID NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "actorType" "AuditActorType" NOT NULL,
    "actorId" VARCHAR(120),
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AuditLog_incidentId_fkey" FOREIGN KEY ("incidentId")
        REFERENCES "Incident"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "Incident_detectedAt_id_idx" ON "Incident"("detectedAt", "id");
CREATE INDEX "Incident_projectId_detectedAt_id_idx" ON "Incident"("projectId", "detectedAt", "id");
CREATE INDEX "Evidence_incidentId_observedAt_id_idx" ON "Evidence"("incidentId", "observedAt", "id");
CREATE INDEX "AuditLog_incidentId_createdAt_id_idx" ON "AuditLog"("incidentId", "createdAt", "id");

COMMIT;
