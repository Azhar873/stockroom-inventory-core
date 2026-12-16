import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

test(
  "50 parallel stock movements leave the balance equal to their movement total",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const adapter = new PrismaPg({
      connectionString: process.env.TEST_DATABASE_URL!,
    });
    const prisma = new PrismaClient({ adapter });
    const suffix = randomUUID().replaceAll("-", "").slice(0, 20);
    let companyId: string | undefined;
    let userId: string | undefined;

    try {
      const company = await prisma.company.create({
        data: { name: `Concurrency test ${suffix}`, code: `TEST-${suffix}` },
      });
      companyId = company.id;
      const user = await prisma.user.create({
        data: {
          name: "Concurrency Test",
          email: `concurrency-${suffix}@example.test`,
          password: "test-password-not-used",
        },
      });
      userId = user.id;
      const site = await prisma.site.create({
        data: {
          companyId: company.id,
          name: "Concurrency Test Site",
          code: "TEST",
        },
      });
      const item = await prisma.item.create({
        data: {
          companyId: company.id,
          sku: `TEST-${suffix}`,
          name: "Concurrency Test Item",
          unit: "pcs",
        },
      });

      const movements = await Promise.all(
        Array.from({ length: 50 }, (_, index) =>
          prisma.$transaction(async (tx) => {
            const movement = await tx.stockMovement.create({
              data: {
                companyId: company.id,
                siteId: site.id,
                itemId: item.id,
                performedById: user.id,
                movementType: "RECEIPT",
                direction: "IN",
                quantity: new Prisma.Decimal(1),
                referenceType: "CONCURRENCY_TEST",
                referenceId: `${suffix}-${index}`,
                idempotencyKey: `concurrency:${suffix}:${index}`,
              },
            });
            await tx.auditLog.create({
              data: {
                companyId: company.id,
                actorUserId: user.id,
                action: "STOCK_MOVEMENT_RECORDED",
                entityType: "StockMovement",
                entityId: movement.id,
              },
            });
            return movement;
          }, { isolationLevel: "Serializable" }),
        ),
      );

      const [aggregate, movementCount] = await Promise.all([
        prisma.stockMovement.aggregate({
          where: { companyId: company.id, siteId: site.id, itemId: item.id },
          _sum: { quantity: true },
        }),
        prisma.stockMovement.count({
          where: { companyId: company.id, siteId: site.id, itemId: item.id },
        }),
      ]);
      const movementTotal = movements.reduce(
        (total, movement) => total.plus(movement.quantity),
        new Prisma.Decimal(0),
      );

      assert.equal(movements.length, 50);
      assert.equal(movementCount, 50);
      assert.equal(aggregate._sum.quantity?.toString(), movementTotal.toString());
      assert.equal(movementTotal.toString(), "50");
    } finally {
      if (companyId) {
        await prisma.stockMovement.deleteMany({ where: { companyId } });
        await prisma.company.delete({ where: { id: companyId } });
      }
      if (userId) {
        await prisma.user.delete({ where: { id: userId } });
      }
      await prisma.$disconnect();
    }
  },
);
