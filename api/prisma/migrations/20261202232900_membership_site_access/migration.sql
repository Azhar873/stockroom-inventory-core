CREATE TABLE "MembershipSiteAccess" (
    "membershipId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MembershipSiteAccess_pkey" PRIMARY KEY ("membershipId", "siteId")
);

CREATE INDEX "MembershipSiteAccess_siteId_idx"
ON "MembershipSiteAccess"("siteId");

ALTER TABLE "MembershipSiteAccess"
ADD CONSTRAINT "MembershipSiteAccess_membershipId_fkey"
FOREIGN KEY ("membershipId") REFERENCES "Membership"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MembershipSiteAccess"
ADD CONSTRAINT "MembershipSiteAccess_siteId_fkey"
FOREIGN KEY ("siteId") REFERENCES "Site"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
