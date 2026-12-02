CREATE TABLE "AuthSession" (
    "id" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AuthSession_membershipId_expiresAt_idx"
    ON "AuthSession"("membershipId", "expiresAt");

ALTER TABLE "AuthSession"
    ADD CONSTRAINT "AuthSession_membershipId_fkey"
    FOREIGN KEY ("membershipId") REFERENCES "Membership"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
