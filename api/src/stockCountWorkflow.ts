import { Prisma } from "@prisma/client";

export type StockCountQuantities = {
  expectedQty: Prisma.Decimal;
  countedQty: Prisma.Decimal;
};

export function getInitialStockCountStatus(lines: StockCountQuantities[]) {
  return lines.some((line) => !line.countedQty.equals(line.expectedQty))
    ? "SUBMITTED"
    : "COMPLETED";
}

export function getStockCountAdjustment(
  expectedQty: Prisma.Decimal,
  countedQty: Prisma.Decimal,
) {
  const difference = countedQty.minus(expectedQty);
  if (difference.isZero()) return null;
  return {
    direction: difference.greaterThan(0) ? "IN" as const : "OUT" as const,
    quantity: difference.abs(),
  };
}
