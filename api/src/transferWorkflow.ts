import { Prisma } from "@prisma/client";

export const TRANSFER_NOT_AVAILABLE_FOR_RECEIVING =
  "Transfer is not available for receiving";

export function assertTransferCanBeReceived(status: string) {
  if (status !== "IN_TRANSIT" && status !== "PARTIALLY_RECEIVED") {
    throw new Error(TRANSFER_NOT_AVAILABLE_FOR_RECEIVING);
  }
}

export function getTransferInTransitQty(
  status: string,
  quantity: Prisma.Decimal,
  receivedQty: Prisma.Decimal,
) {
  if (status !== "IN_TRANSIT" && status !== "PARTIALLY_RECEIVED") {
    return new Prisma.Decimal(0);
  }
  return quantity.minus(receivedQty);
}
