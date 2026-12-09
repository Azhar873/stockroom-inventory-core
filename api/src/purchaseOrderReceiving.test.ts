import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import {
  getOutstandingPurchaseOrderQty,
  OVER_RECEIPT_MESSAGE,
} from "./purchaseOrderReceiving.js";

test("receiving 3 of 5 units leaves 2 outstanding", () => {
  const outstandingQty = getOutstandingPurchaseOrderQty(
    new Prisma.Decimal(5),
    new Prisma.Decimal(0),
    new Prisma.Decimal(3),
  );

  assert.equal(outstandingQty.toString(), "2");
});

test("rejects a receipt that exceeds the ordered quantity", () => {
  assert.throws(
    () =>
      getOutstandingPurchaseOrderQty(
        new Prisma.Decimal(5),
        new Prisma.Decimal(3),
        new Prisma.Decimal(3),
      ),
    { message: OVER_RECEIPT_MESSAGE },
  );
});
