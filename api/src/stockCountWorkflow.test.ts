import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import {
  getInitialStockCountStatus,
  getStockCountAdjustment,
} from "./stockCountWorkflow.js";

test("a count with a variance is sent for approval", () => {
  const status = getInitialStockCountStatus([
    {
      expectedQty: new Prisma.Decimal(10),
      countedQty: new Prisma.Decimal(8),
    },
  ]);

  assert.equal(status, "SUBMITTED");
});

test("a count without a variance completes without approval", () => {
  const status = getInitialStockCountStatus([
    {
      expectedQty: new Prisma.Decimal(10),
      countedQty: new Prisma.Decimal(10),
    },
    {
      expectedQty: new Prisma.Decimal(0),
      countedQty: new Prisma.Decimal(0),
    },
  ]);

  assert.equal(status, "COMPLETED");
});

test("approval produces an outbound adjustment for a shortage", () => {
  const adjustment = getStockCountAdjustment(
    new Prisma.Decimal(10),
    new Prisma.Decimal(8),
  );

  assert.deepEqual(adjustment, {
    direction: "OUT",
    quantity: new Prisma.Decimal(2),
  });
});

test("approval produces an inbound adjustment for a surplus", () => {
  const adjustment = getStockCountAdjustment(
    new Prisma.Decimal(8),
    new Prisma.Decimal(10),
  );

  assert.deepEqual(adjustment, {
    direction: "IN",
    quantity: new Prisma.Decimal(2),
  });
});

test("a zero variance produces no adjustment", () => {
  const adjustment = getStockCountAdjustment(
    new Prisma.Decimal(10),
    new Prisma.Decimal(10),
  );

  assert.equal(adjustment, null);
});
