import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import {
  assertTransferCanBeReceived,
  getTransferInTransitQty,
  TRANSFER_NOT_AVAILABLE_FOR_RECEIVING,
} from "./transferWorkflow.js";

test("a transfer cannot be received before it has been dispatched", () => {
  assert.throws(
    () => assertTransferCanBeReceived("DRAFT"),
    { message: TRANSFER_NOT_AVAILABLE_FOR_RECEIVING },
  );
});

test("dispatched and partially received transfers remain receivable", () => {
  assert.doesNotThrow(() => assertTransferCanBeReceived("IN_TRANSIT"));
  assert.doesNotThrow(() => assertTransferCanBeReceived("PARTIALLY_RECEIVED"));
});

test("in-transit quantity excludes quantities already received", () => {
  const inTransit = getTransferInTransitQty(
    "PARTIALLY_RECEIVED",
    new Prisma.Decimal(5),
    new Prisma.Decimal(2),
  );

  assert.equal(inTransit.toString(), "3");
});

test("draft transfer quantity is not counted as in transit", () => {
  const inTransit = getTransferInTransitQty(
    "DRAFT",
    new Prisma.Decimal(5),
    new Prisma.Decimal(0),
  );

  assert.equal(inTransit.toString(), "0");
});
