import type { Request, RequestHandler } from "express";
import type { Prisma, PrismaClient } from "@prisma/client";

type LedgerAuth = {
  companyId: string;
  membershipId: string;
  role: string;
};

function hasFullSiteAccess(auth: LedgerAuth) {
  return ["OWNER", "ADMIN", "MANAGER"].includes(auth.role);
}

export function createLedgerHandler(prisma: PrismaClient): RequestHandler {
  return async (req, res) => {
    const auth = (req as Request & { auth: LedgerAuth }).auth;
    const requestedLimit = Number(req.query.limit);
    const requestedOffset = Number(req.query.offset);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(Math.floor(requestedLimit), 1), 100)
      : 50;
    const offset = Number.isFinite(requestedOffset)
      ? Math.max(Math.floor(requestedOffset), 0)
      : 0;
    const siteId = typeof req.query.siteId === "string" ? req.query.siteId : undefined;
    const itemId = typeof req.query.itemId === "string" ? req.query.itemId : undefined;

    const where: Prisma.StockMovementWhereInput = {
      companyId: auth.companyId,
      ...(siteId ? { siteId } : {}),
      ...(itemId ? { itemId } : {}),
      ...(!hasFullSiteAccess(auth)
        ? {
            site: {
              is: {
                memberAccess: {
                  some: { membershipId: auth.membershipId },
                },
              },
            },
          }
        : {}),
    };
    const [movements, total] = await prisma.$transaction([
      prisma.stockMovement.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: offset,
        take: limit,
        include: {
          site: { select: { id: true, name: true, code: true } },
          item: { select: { id: true, sku: true, name: true, unit: true } },
          performedBy: { select: { id: true, name: true } },
        },
      }),
      prisma.stockMovement.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      movements,
      pagination: { limit, offset, total },
    });
  };
}
