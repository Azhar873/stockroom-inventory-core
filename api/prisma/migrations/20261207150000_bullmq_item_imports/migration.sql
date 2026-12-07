CREATE TYPE "ItemImportStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED');

ALTER TABLE "ItemImport"
ADD COLUMN "sourceHash" TEXT,
ADD COLUMN "status" "ItemImportStatus" NOT NULL DEFAULT 'COMPLETED',
ADD COLUMN "rows" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "failureMessage" TEXT;

CREATE UNIQUE INDEX "ItemImport_companyId_sourceHash_key"
ON "ItemImport"("companyId", "sourceHash");
