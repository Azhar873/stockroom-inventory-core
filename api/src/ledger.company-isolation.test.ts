import assert from "node:assert/strict";
import express, { type RequestHandler } from "express";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { createLedgerHandler } from "./ledger.js";

test("a logged-in company user cannot read another company's stock", async (t) => {
  const companies = [
    { id: "company-a", name: "Company A" },
    { id: "company-b", name: "Company B" },
  ];
  const items = [
    { id: "item-a", companyId: companies[0]!.id, sku: "A-001", name: "Item A", unit: "pcs" },
    { id: "item-b", companyId: companies[1]!.id, sku: "B-001", name: "Item B", unit: "pcs" },
  ];
  const sites = [
    { id: "site-a", companyId: companies[0]!.id, name: "Site A", code: "A" },
    { id: "site-b", companyId: companies[1]!.id, name: "Site B", code: "B" },
  ];
  const movements = items.map((item, index) => ({
    id: `movement-${index + 1}`,
    companyId: item.companyId,
    siteId: sites[index]!.id,
    itemId: item.id,
    performedById: `user-${index + 1}`,
    movementType: "RECEIPT",
    direction: "IN",
    quantity: "5",
    referenceType: "TEST",
    referenceId: `receipt-${index + 1}`,
    idempotencyKey: `receipt-${index + 1}`,
    notes: null,
    createdAt: new Date().toISOString(),
    site: sites[index],
    item,
    performedBy: { id: `user-${index + 1}`, name: `User ${index + 1}` },
  }));
  const filterMovements = (where: {
    companyId?: string;
    siteId?: string;
    itemId?: string;
  }) => movements.filter((movement) =>
    (!where.companyId || movement.companyId === where.companyId) &&
    (!where.siteId || movement.siteId === where.siteId) &&
    (!where.itemId || movement.itemId === where.itemId),
  );
  const prismaMock = {
    stockMovement: {
      findMany: async ({ where }: { where: Parameters<typeof filterMovements>[0] }) =>
        filterMovements(where),
      count: async ({ where }: { where: Parameters<typeof filterMovements>[0] }) =>
        filterMovements(where).length,
    },
    $transaction: (operations: Array<Promise<unknown>>) => Promise.all(operations),
  } as unknown as PrismaClient;

  const app = express();
  app.use(((req, _res, next) => {
    Object.assign(req, {
      auth: {
        userId: "user-1",
        companyId: companies[0]!.id,
        membershipId: "membership-a",
        sessionId: "session-a",
        role: "OWNER",
      },
    });
    next();
  }) as RequestHandler);
  app.get("/ledger", createLedgerHandler(prismaMock));

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));

  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const response = await fetch(`http://127.0.0.1:${address.port}/ledger?companyId=company-b`);
  assert.equal(response.status, 200);
  const body = await response.json() as {
    movements: Array<{ id: string; companyId: string; itemId: string }>;
    pagination: { total: number };
  };

  assert.deepEqual(body.movements.map((movement) => movement.id), ["movement-1"]);
  assert.equal(body.movements[0]?.companyId, companies[0]!.id);
  assert.equal(body.movements[0]?.itemId, items[0]!.id);
  assert.equal(body.pagination.total, 1);
});
