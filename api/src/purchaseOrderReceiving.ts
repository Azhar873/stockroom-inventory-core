import { Prisma } from "@prisma/client";

export const OVER_RECEIPT_MESSAGE =
  "Received quantity exceeds the outstanding purchase order quantity";

export function getOutstandingPurchaseOrderQty(
  orderedQty: Prisma.Decimal,
  receivedQty: Prisma.Decimal,
  incomingQty: Prisma.Decimal,
) {
  const totalReceived = receivedQty.plus(incomingQty);
  if (totalReceived.greaterThan(orderedQty)) {
    throw new Error(OVER_RECEIPT_MESSAGE);
  }
  return orderedQty.minus(totalReceived);
}
