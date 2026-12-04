import { Router, type RequestHandler } from "express";
import {
  Prisma,
  PrismaClient,
  type StockDirection,
  type StockMovementType,
} from "@prisma/client";
import { z } from "zod";

type InventoryDependencies = {
  prisma: PrismaClient;
  requirePermission: (permission: string) => RequestHandler;
};

const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
});

const unitSchema = z.object({
  name: z.string().trim().min(1).max(40),
  symbol: z.string().trim().min(1).max(12),
});

const conversionSchema = z.object({
  fromUnitId: z.string().uuid(),
  toUnitId: z.string().uuid(),
  factor: z.coerce.number().finite().positive().max(1_000_000_000),
});

const itemCreateSchema = z.object({
  sku: z.string().trim().min(1).max(80),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).nullable().optional(),
  barcode: z.string().trim().max(100).nullable().optional(),
  unit: z.string().trim().min(1).max(30).default("pcs"),
  unitId: z.string().uuid().nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
});

const itemUpdateSchema = itemCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0);

const purchaseOrderSchema = z.object({
  orderNumber: z.string().trim().min(2).max(60),
  supplierName: z.string().trim().min(2).max(160),
  lines: z.array(z.object({
    itemId: z.string().uuid(),
    orderedQty: z.coerce.number().finite().positive().max(999_999_999),
    unitCost: z.coerce.number().finite().nonnegative().max(999_999_999).optional(),
  })).min(1).max(500),
});

const receiptSchema = z.object({
  purchaseOrderId: z.string().uuid(),
  siteId: z.string().uuid(),
  reference: z.string().trim().max(100).optional(),
  lines: z.array(z.object({
    purchaseOrderLineId: z.string().uuid(),
    quantity: z.coerce.number().finite().positive().max(999_999_999),
  })).min(1).max(500),
});

const transferSchema = z.object({
  reference: z.string().trim().min(2).max(60),
  sourceSiteId: z.string().uuid(),
  destinationSiteId: z.string().uuid(),
  lines: z.array(z.object({
    itemId: z.string().uuid(),
    quantity: z.coerce.number().finite().positive().max(999_999_999),
  })).min(1).max(500),
});

const countSchema = z.object({
  reference: z.string().trim().min(2).max(60),
  siteId: z.string().uuid(),
  lines: z.array(z.object({
    itemId: z.string().uuid(),
    countedQty: z.coerce.number().finite().nonnegative().max(999_999_999),
  })).min(1).max(500),
});

const receiveTransferSchema = z.object({
  lines: z.array(z.object({
    transferLineId: z.string().uuid(),
    quantity: z.coerce.number().finite().positive().max(999_999_999),
  })).min(1).max(500),
});

function isUniqueConstraintError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

function csvRows(text: string): Array<{ line: number; values: string[] }> {
  const rows: Array<{ line: number; values: string[] }> = [];
  let values: string[] = [];
  let value = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        value += character;
        if (character === "\n") line += 1;
      }
      continue;
    }

    if (character === '"' && value.length === 0) {
      quoted = true;
    } else if (character === ",") {
      values.push(value.trim());
      value = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      values.push(value.trim());
      if (values.some((entry) => entry.length > 0)) rows.push({ line: rowLine, values });
      values = [];
      value = "";
      line += 1;
      rowLine = line;
    } else {
      value += character;
    }
  }

  if (quoted) throw new Error("CSV contains an unclosed quoted field");
  values.push(value.trim());
  if (values.some((entry) => entry.length > 0)) rows.push({ line: rowLine, values });
  return rows;
}

function decimal(value: number) {
  return new Prisma.Decimal(value.toFixed(3));
}

async function writeAudit(
  tx: Prisma.TransactionClient,
  input: {
    companyId: string;
    actorUserId: string;
    action: string;
    entityType: string;
    entityId: string;
    summary: string;
  },
) {
  await tx.auditLog.create({ data: input });
}

async function assertActiveSite(
  tx: Prisma.TransactionClient,
  companyId: string,
  siteId: string,
) {
  const site = await tx.site.findFirst({
    where: { id: siteId, companyId, isActive: true },
  });
  if (!site) throw new Error("An active site in this organisation is required");
  return site;
}

async function assertSiteAccess(
  tx: Prisma.TransactionClient,
  auth: NonNullable<Express.Request["auth"]>,
  siteId: string,
) {
  const site = await assertActiveSite(tx, auth.companyId, siteId);
  if (
    !["OWNER", "ADMIN", "MANAGER"].includes(auth.role) &&
    !(await tx.membershipSiteAccess.findUnique({
      where: {
        membershipId_siteId: {
          membershipId: auth.membershipId,
          siteId,
        },
      },
    }))
  ) {
    throw new Error("You do not have access to the selected site");
  }
  return site;
}

async function assertActiveItems(
  tx: Prisma.TransactionClient,
  companyId: string,
  itemIds: string[],
) {
  const uniqueIds = [...new Set(itemIds)];
  if (uniqueIds.length !== itemIds.length) {
    throw new Error("Each item may only appear once");
  }
  const items = await tx.item.findMany({
    where: { id: { in: uniqueIds }, companyId, isActive: true },
  });
  if (items.length !== uniqueIds.length) {
    throw new Error("One or more items are unavailable in this organisation");
  }
  return items;
}

async function getStockBalance(
  tx: Prisma.TransactionClient,
  companyId: string,
  siteId: string,
  itemId: string,
) {
  const [incoming, outgoing] = await Promise.all([
    tx.stockMovement.aggregate({
      where: { companyId, siteId, itemId, direction: "IN" },
      _sum: { quantity: true },
    }),
    tx.stockMovement.aggregate({
      where: { companyId, siteId, itemId, direction: "OUT" },
      _sum: { quantity: true },
    }),
  ]);
  return (incoming._sum.quantity ?? new Prisma.Decimal(0)).minus(
    outgoing._sum.quantity ?? new Prisma.Decimal(0),
  );
}

async function createMovement(
  tx: Prisma.TransactionClient,
  input: {
    companyId: string;
    siteId: string;
    itemId: string;
    userId: string;
    movementType: StockMovementType;
    direction: StockDirection;
    quantity: Prisma.Decimal;
    referenceType: string;
    referenceId: string;
    idempotencyKey: string;
    notes?: string;
  },
) {
  return tx.stockMovement.create({
    data: {
      companyId: input.companyId,
      siteId: input.siteId,
      itemId: input.itemId,
      movementType: input.movementType,
      direction: input.direction,
      quantity: input.quantity,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      idempotencyKey: input.idempotencyKey,
      notes: input.notes,
      performedById: input.userId,
    },
  });
}

export function createInventoryRouter({
  prisma,
  requirePermission,
}: InventoryDependencies) {
  const router = Router();

  router.get("/categories", requirePermission("items:read"), async (req, res) => {
    const categories = await prisma.category.findMany({
      where: { companyId: req.auth!.companyId },
      orderBy: { name: "asc" },
    });
    return res.json({ success: true, categories });
  });

  router.post("/categories", requirePermission("catalog:write"), async (req, res) => {
    const validation = categorySchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid category",
        errors: validation.error.flatten(),
      });
    }
    try {
      const category = await prisma.$transaction(async (tx) => {
        const created = await tx.category.create({
          data: { companyId: req.auth!.companyId, name: validation.data.name },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "CATEGORY_CREATED",
          entityType: "Category",
          entityId: created.id,
          summary: `Created category ${created.name}`,
        });
        return created;
      });
      return res.status(201).json({ success: true, category });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({ success: false, message: "Category already exists" });
      }
      console.error("Category creation error:", error);
      return res.status(500).json({ success: false, message: "Unable to create category" });
    }
  });

  router.patch("/categories/:categoryId", requirePermission("catalog:write"), async (req, res) => {
    const validation = categorySchema.partial().extend({ isActive: z.boolean().optional() })
      .refine((value) => Object.keys(value).length > 0).safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, message: "Invalid category", errors: validation.error.flatten() });
    }
    try {
      const category = await prisma.category.findFirst({
        where: { id: req.params.categoryId, companyId: req.auth!.companyId },
      });
      if (!category) return res.status(404).json({ success: false, message: "Category not found" });
      const updated = await prisma.$transaction(async (tx) => {
        const result = await tx.category.update({
          where: { id: category.id },
          data: validation.data,
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "CATEGORY_UPDATED",
          entityType: "Category",
          entityId: result.id,
          summary: `Updated category ${result.name}`,
        });
        return result;
      });
      return res.json({ success: true, category: updated });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({ success: false, message: "Category already exists" });
      }
      console.error("Category update error:", error);
      return res.status(500).json({ success: false, message: "Unable to update category" });
    }
  });

  router.get("/units", requirePermission("items:read"), async (req, res) => {
    const [units, conversions] = await Promise.all([
      prisma.unit.findMany({
        where: { companyId: req.auth!.companyId },
        orderBy: { name: "asc" },
      }),
      prisma.unitConversion.findMany({
        where: { companyId: req.auth!.companyId },
        include: {
          fromUnit: { select: { id: true, name: true, symbol: true } },
          toUnit: { select: { id: true, name: true, symbol: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    return res.json({ success: true, units, conversions });
  });

  router.post("/units", requirePermission("catalog:write"), async (req, res) => {
    const validation = unitSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, message: "Invalid unit", errors: validation.error.flatten() });
    }
    try {
      const unit = await prisma.$transaction(async (tx) => {
        const created = await tx.unit.create({
          data: { companyId: req.auth!.companyId, ...validation.data },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "UNIT_CREATED",
          entityType: "Unit",
          entityId: created.id,
          summary: `Created unit ${created.name} (${created.symbol})`,
        });
        return created;
      });
      return res.status(201).json({ success: true, unit });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({ success: false, message: "Unit name or symbol already exists" });
      }
      console.error("Unit creation error:", error);
      return res.status(500).json({ success: false, message: "Unable to create unit" });
    }
  });

  router.patch("/units/:unitId", requirePermission("catalog:write"), async (req, res) => {
    const validation = unitSchema.partial().extend({ isActive: z.boolean().optional() })
      .refine((value) => Object.keys(value).length > 0).safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, message: "Invalid unit", errors: validation.error.flatten() });
    }
    try {
      const existing = await prisma.unit.findFirst({
        where: { id: req.params.unitId, companyId: req.auth!.companyId },
      });
      if (!existing) return res.status(404).json({ success: false, message: "Unit not found" });
      const unit = await prisma.$transaction(async (tx) => {
        const updated = await tx.unit.update({
          where: { id: existing.id },
          data: validation.data,
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "UNIT_UPDATED",
          entityType: "Unit",
          entityId: updated.id,
          summary: `Updated unit ${updated.name} (${updated.symbol})`,
        });
        return updated;
      });
      return res.json({ success: true, unit });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({ success: false, message: "Unit name or symbol already exists" });
      }
      console.error("Unit update error:", error);
      return res.status(500).json({ success: false, message: "Unable to update unit" });
    }
  });

  router.post("/units/conversions", requirePermission("catalog:write"), async (req, res) => {
    const validation = conversionSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, message: "Invalid unit conversion", errors: validation.error.flatten() });
    }
    const { fromUnitId, toUnitId, factor } = validation.data;
    if (fromUnitId === toUnitId) {
      return res.status(400).json({ success: false, message: "Choose two different units" });
    }
    try {
      const conversion = await prisma.$transaction(async (tx) => {
        const units = await tx.unit.findMany({
          where: {
            id: { in: [fromUnitId, toUnitId] },
            companyId: req.auth!.companyId,
            isActive: true,
          },
        });
        if (units.length !== 2) throw new Error("Choose active units from this organisation");
        const created = await tx.unitConversion.create({
          data: {
            companyId: req.auth!.companyId,
            fromUnitId,
            toUnitId,
            factor: new Prisma.Decimal(factor),
          },
          include: { fromUnit: true, toUnit: true },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "UNIT_CONVERSION_CREATED",
          entityType: "UnitConversion",
          entityId: created.id,
          summary: `1 ${created.fromUnit.symbol} = ${factor} ${created.toUnit.symbol}`,
        });
        return created;
      });
      return res.status(201).json({ success: true, conversion });
    } catch (error) {
      if (error instanceof Error && error.message === "Choose active units from this organisation") {
        return res.status(400).json({ success: false, message: error.message });
      }
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({ success: false, message: "Conversion already exists" });
      }
      console.error("Unit conversion error:", error);
      return res.status(500).json({ success: false, message: "Unable to create conversion" });
    }
  });

  router.post("/units/convert", requirePermission("items:read"), async (req, res) => {
    const validation = conversionSchema.omit({ factor: true }).extend({
      quantity: z.coerce.number().finite().nonnegative().max(999_999_999),
    }).safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, message: "Invalid conversion request", errors: validation.error.flatten() });
    }
    const { fromUnitId, toUnitId, quantity } = validation.data;
    if (fromUnitId === toUnitId) {
      const unit = await prisma.unit.findFirst({
        where: { id: fromUnitId, companyId: req.auth!.companyId },
      });
      if (!unit) return res.status(404).json({ success: false, message: "Unit not found" });
      return res.json({
        success: true,
        quantity,
        fromSymbol: unit.symbol,
        toSymbol: unit.symbol,
      });
    }
    const [conversion, reverse] = await Promise.all([
      prisma.unitConversion.findFirst({
        where: { companyId: req.auth!.companyId, fromUnitId, toUnitId },
        include: { fromUnit: true, toUnit: true },
      }),
      prisma.unitConversion.findFirst({
        where: { companyId: req.auth!.companyId, fromUnitId: toUnitId, toUnitId: fromUnitId },
        include: { fromUnit: true, toUnit: true },
      }),
    ]);
    if (!conversion && !reverse) {
      return res.status(404).json({ success: false, message: "No conversion exists for these units" });
    }
    const factor = conversion?.factor ?? new Prisma.Decimal(1).dividedBy(reverse!.factor);
    return res.json({
      success: true,
      quantity: new Prisma.Decimal(quantity).mul(factor).toDecimalPlaces(6).toNumber(),
      fromSymbol: conversion?.fromUnit.symbol ?? reverse!.toUnit.symbol,
      toSymbol: conversion?.toUnit.symbol ?? reverse!.fromUnit.symbol,
    });
  });

  router.get("/items", requirePermission("items:read"), async (req, res) => {
    const requestedLimit = Number(req.query.limit);
    const requestedOffset = Number(req.query.offset);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(Math.floor(requestedLimit), 1), 100)
      : 25;
    const offset = Number.isFinite(requestedOffset) ? Math.max(Math.floor(requestedOffset), 0) : 0;
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : undefined;
    const activeOnly = req.query.active !== "false";
    const where: Prisma.ItemWhereInput = {
      companyId: req.auth!.companyId,
      ...(activeOnly ? { isActive: true } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(search
        ? {
            OR: [
              { sku: { contains: search, mode: "insensitive" } },
              { name: { contains: search, mode: "insensitive" } },
              { barcode: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.item.findMany({
        where,
        orderBy: { name: "asc" },
        skip: offset,
        take: limit,
        include: {
          category: { select: { id: true, name: true } },
          unitDefinition: { select: { id: true, name: true, symbol: true } },
        },
      }),
      prisma.item.count({ where }),
    ]);
    return res.json({ success: true, items, pagination: { limit, offset, total } });
  });

  router.post("/items", requirePermission("items:write"), async (req, res) => {
    const validation = itemCreateSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, message: "Invalid item", errors: validation.error.flatten() });
    }
    const input = validation.data;
    try {
      const item = await prisma.$transaction(async (tx) => {
        let unit = input.unit;
        if (input.categoryId) {
          const category = await tx.category.findFirst({
            where: { id: input.categoryId, companyId: req.auth!.companyId, isActive: true },
          });
          if (!category) throw new Error("Choose an active category from this organisation");
        }
        if (input.unitId) {
          const unitDefinition = await tx.unit.findFirst({
            where: { id: input.unitId, companyId: req.auth!.companyId, isActive: true },
          });
          if (!unitDefinition) throw new Error("Choose an active unit from this organisation");
          unit = unitDefinition.symbol;
        }
        const created = await tx.item.create({
          data: {
            ...input,
            unit,
            companyId: req.auth!.companyId,
          },
          include: {
            category: { select: { id: true, name: true } },
            unitDefinition: { select: { id: true, name: true, symbol: true } },
          },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "ITEM_CREATED",
          entityType: "Item",
          entityId: created.id,
          summary: `Created item ${created.sku} (${created.name})`,
        });
        return created;
      });
      return res.status(201).json({ success: true, item });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({ success: false, message: "SKU already exists in this organisation" });
      }
      if (error instanceof Error && error.message.startsWith("Choose an active")) {
        return res.status(400).json({ success: false, message: error.message });
      }
      console.error("Item creation error:", error);
      return res.status(500).json({ success: false, message: "Unable to create item" });
    }
  });

  router.patch("/items/:itemId", requirePermission("items:write"), async (req, res) => {
    const validation = itemUpdateSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, message: "Invalid item", errors: validation.error.flatten() });
    }
    try {
      const existing = await prisma.item.findFirst({
        where: { id: req.params.itemId, companyId: req.auth!.companyId },
      });
      if (!existing) return res.status(404).json({ success: false, message: "Item not found" });
      const input = validation.data;
      const item = await prisma.$transaction(async (tx) => {
        let unit = input.unit;
        if (input.categoryId) {
          const category = await tx.category.findFirst({
            where: { id: input.categoryId, companyId: req.auth!.companyId, isActive: true },
          });
          if (!category) throw new Error("Choose an active category from this organisation");
        }
        if (input.unitId) {
          const unitDefinition = await tx.unit.findFirst({
            where: { id: input.unitId, companyId: req.auth!.companyId, isActive: true },
          });
          if (!unitDefinition) throw new Error("Choose an active unit from this organisation");
          unit = unitDefinition.symbol;
        }
        const updated = await tx.item.update({
          where: { id: existing.id },
          data: { ...input, ...(unit !== undefined ? { unit } : {}) },
          include: {
            category: { select: { id: true, name: true } },
            unitDefinition: { select: { id: true, name: true, symbol: true } },
          },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "ITEM_UPDATED",
          entityType: "Item",
          entityId: updated.id,
          summary: `Updated item ${updated.sku} (${updated.name})`,
        });
        return updated;
      });
      return res.json({ success: true, item });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({ success: false, message: "SKU already exists in this organisation" });
      }
      if (error instanceof Error && error.message.startsWith("Choose an active")) {
        return res.status(400).json({ success: false, message: error.message });
      }
      console.error("Item update error:", error);
      return res.status(500).json({ success: false, message: "Unable to update item" });
    }
  });

  router.post("/imports/items", requirePermission("imports:write"), async (req, res) => {
    const validation = z.object({
      fileName: z.string().trim().max(200).optional(),
      csvContent: z.string().min(1).max(1_000_000),
    }).safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, message: "Provide CSV content up to 1 MB", errors: validation.error.flatten() });
    }
    let rows: Array<{ line: number; values: string[] }>;
    try {
      rows = csvRows(validation.data.csvContent.replace(/^\uFEFF/, ""));
    } catch (error) {
      return res.status(400).json({ success: false, message: error instanceof Error ? error.message : "Invalid CSV" });
    }
    if (rows.length < 2) return res.status(400).json({ success: false, message: "CSV must include a header and at least one item row" });
    if (rows.length > 2001) return res.status(400).json({ success: false, message: "CSV is limited to 2,000 item rows" });

    const headers = rows[0]!.values.map((header) => header.toLowerCase());
    const requiredHeaders = ["sku", "name", "unit"];
    const missing = requiredHeaders.filter((header) => !headers.includes(header));
    if (missing.length) {
      return res.status(400).json({ success: false, message: `Missing required columns: ${missing.join(", ")}` });
    }
    const indexes = new Map(headers.map((header, index) => [header, index]));
    const errors: Array<{ row: number; sku?: string; message: string }> = [];
    const accepted: Array<{
      row: number;
      sku: string;
      name: string;
      unit: string;
      description: string | null;
      barcode: string | null;
      categoryName: string | null;
    }> = [];
    const seen = new Set<string>();

    for (const row of rows.slice(1)) {
      const get = (column: string) => {
        const index = indexes.get(column);
        return index === undefined ? "" : (row.values[index] ?? "").trim();
      };
      const sku = get("sku");
      const name = get("name");
      const unit = get("unit");
      const rowErrors: string[] = [];
      if (!sku || sku.length > 80) rowErrors.push("SKU is required and must be at most 80 characters");
      if (!name || name.length < 2 || name.length > 160) rowErrors.push("Name must be 2–160 characters");
      if (!unit || unit.length > 30) rowErrors.push("Unit is required and must be at most 30 characters");
      const key = sku.toUpperCase();
      if (key && seen.has(key)) rowErrors.push("Duplicate SKU in this file");
      if (key) seen.add(key);
      if (rowErrors.length) {
        errors.push({ row: row.line, sku: sku || undefined, message: rowErrors.join("; ") });
      } else {
        accepted.push({
          row: row.line,
          sku,
          name,
          unit,
          description: get("description") || null,
          barcode: get("barcode") || null,
          categoryName: get("category") || null,
        });
      }
    }

    if (accepted.length) {
      const existing = await prisma.item.findMany({
        where: {
          companyId: req.auth!.companyId,
          sku: { in: accepted.map((item) => item.sku), mode: "insensitive" },
        },
        select: { sku: true },
      });
      const existingSkus = new Set(existing.map((item) => item.sku.toUpperCase()));
      for (let index = accepted.length - 1; index >= 0; index -= 1) {
        const item = accepted[index]!;
        if (existingSkus.has(item.sku.toUpperCase())) {
          errors.push({ row: item.row, sku: item.sku, message: "SKU already exists in this organisation" });
          accepted.splice(index, 1);
        }
      }
    }

    try {
      const imported = await prisma.$transaction(async (tx) => {
        const categoryNames = [...new Set(
          accepted.map((item) => item.categoryName).filter((name): name is string => Boolean(name)),
        )];
        const categories = categoryNames.length
          ? await tx.category.findMany({
              where: { companyId: req.auth!.companyId, isActive: true, name: { in: categoryNames, mode: "insensitive" } },
            })
          : [];
        const categoryByName = new Map(categories.map((category) => [category.name.toLowerCase(), category]));
        for (const item of accepted) {
          if (item.categoryName && !categoryByName.has(item.categoryName.toLowerCase())) {
            errors.push({ row: item.row, sku: item.sku, message: `Unknown category "${item.categoryName}"` });
          }
        }
        const valid = accepted.filter((item) =>
          !item.categoryName || categoryByName.has(item.categoryName.toLowerCase()),
        );
        if (valid.length) {
          await tx.item.createMany({
            data: valid.map((item) => ({
              companyId: req.auth!.companyId,
              sku: item.sku,
              name: item.name,
              unit: item.unit,
              description: item.description,
              barcode: item.barcode,
              categoryId: item.categoryName
                ? categoryByName.get(item.categoryName.toLowerCase())!.id
                : null,
            })),
          });
        }
        const importedCount = valid.length;
        const importRecord = await tx.itemImport.create({
          data: {
            companyId: req.auth!.companyId,
            importedById: req.auth!.userId,
            fileName: validation.data.fileName,
            totalRows: rows.length - 1,
            importedRows: importedCount,
            failedRows: errors.length,
            errors,
          },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "ITEM_IMPORT_COMPLETED",
          entityType: "ItemImport",
          entityId: importRecord.id,
          summary: `Imported ${importedCount} of ${rows.length - 1} items`,
        });
        return { importedCount, importRecord };
      });
      return res.status(201).json({
        success: true,
        report: {
          id: imported.importRecord.id,
          totalRows: rows.length - 1,
          importedRows: imported.importedCount,
          failedRows: errors.length,
          errors: errors.sort((left, right) => left.row - right.row),
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({ success: false, message: "One or more SKUs were added by another request; reload and retry the failed rows" });
      }
      console.error("Item import error:", error);
      return res.status(500).json({ success: false, message: "Unable to import items" });
    }
  });

  router.get("/imports", requirePermission("imports:read"), async (req, res) => {
    const imports = await prisma.itemImport.findMany({
      where: { companyId: req.auth!.companyId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return res.json({ success: true, imports });
  });

  router.get("/purchase-orders", requirePermission("receiving:read"), async (req, res) => {
    const orders = await prisma.purchaseOrder.findMany({
      where: { companyId: req.auth!.companyId },
      orderBy: { createdAt: "desc" },
      include: { lines: { include: { item: { select: { id: true, sku: true, name: true, unit: true } } } } },
    });
    return res.json({ success: true, purchaseOrders: orders });
  });

  router.post("/purchase-orders/:orderId/cancel", requirePermission("receiving:write"), async (req, res) => {
    const order = await prisma.purchaseOrder.findFirst({
      where: { id: req.params.orderId, companyId: req.auth!.companyId },
    });
    if (!order) return res.status(404).json({ success: false, message: "Purchase order not found" });
    if (order.status === "RECEIVED" || order.status === "CANCELLED") {
      return res.status(409).json({ success: false, message: "This purchase order cannot be cancelled" });
    }
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.purchaseOrder.update({
        where: { id: order.id },
        data: { status: "CANCELLED" },
      });
      await writeAudit(tx, {
        companyId: req.auth!.companyId,
        actorUserId: req.auth!.userId,
        action: "PURCHASE_ORDER_CANCELLED",
        entityType: "PurchaseOrder",
        entityId: order.id,
        summary: `Cancelled purchase order ${order.orderNumber}`,
      });
      return result;
    });
    return res.json({ success: true, purchaseOrder: updated });
  });

  router.get("/receiving", requirePermission("receiving:read"), async (req, res) => {
    const receipts = await prisma.goodsReceipt.findMany({
      where: { companyId: req.auth!.companyId },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        site: { select: { id: true, name: true, code: true } },
        purchaseOrder: { select: { id: true, orderNumber: true, supplierName: true } },
        lines: { include: { item: { select: { id: true, sku: true, name: true, unit: true } } } },
      },
    });
    return res.json({ success: true, receipts });
  });

  router.post("/purchase-orders", requirePermission("receiving:write"), async (req, res) => {
    const validation = purchaseOrderSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, message: "Invalid purchase order", errors: validation.error.flatten() });
    }
    if (new Set(validation.data.lines.map((line) => line.itemId)).size !== validation.data.lines.length) {
      return res.status(400).json({ success: false, message: "Each item may only appear once on an order" });
    }
    try {
      const order = await prisma.$transaction(async (tx) => {
        await assertActiveItems(tx, req.auth!.companyId, validation.data.lines.map((line) => line.itemId));
        const created = await tx.purchaseOrder.create({
          data: {
            companyId: req.auth!.companyId,
            orderNumber: validation.data.orderNumber,
            supplierName: validation.data.supplierName,
            createdById: req.auth!.userId,
            lines: {
              create: validation.data.lines.map((line) => ({
                itemId: line.itemId,
                orderedQty: decimal(line.orderedQty),
                unitCost: line.unitCost === undefined ? undefined : new Prisma.Decimal(line.unitCost),
              })),
            },
          },
          include: { lines: { include: { item: true } } },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "PURCHASE_ORDER_CREATED",
          entityType: "PurchaseOrder",
          entityId: created.id,
          summary: `Created purchase order ${created.orderNumber}`,
        });
        return created;
      });
      return res.status(201).json({ success: true, purchaseOrder: order });
    } catch (error) {
      if (isUniqueConstraintError(error)) return res.status(409).json({ success: false, message: "Order number already exists" });
      if (error instanceof Error && error.message.startsWith("One or more")) return res.status(400).json({ success: false, message: error.message });
      console.error("Purchase order creation error:", error);
      return res.status(500).json({ success: false, message: "Unable to create purchase order" });
    }
  });

  router.post("/receiving", requirePermission("receiving:write"), async (req, res) => {
    const validation = receiptSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, message: "Invalid goods receipt", errors: validation.error.flatten() });
    }
    try {
      const receipt = await prisma.$transaction(async (tx) => {
        const site = await assertSiteAccess(tx, req.auth!, validation.data.siteId);
        const order = await tx.purchaseOrder.findFirst({
          where: { id: validation.data.purchaseOrderId, companyId: req.auth!.companyId },
          include: { lines: true },
        });
        if (!order || order.status === "CANCELLED" || order.status === "RECEIVED") {
          throw new Error("Purchase order is unavailable for receiving");
        }
        const uniqueLineIds = new Set(validation.data.lines.map((line) => line.purchaseOrderLineId));
        if (uniqueLineIds.size !== validation.data.lines.length) {
          throw new Error("Each purchase order line may only appear once per receipt");
        }
        const orderLines = new Map(order.lines.map((line) => [line.id, line]));
        const receiptLines = validation.data.lines.map((line) => {
          const orderLine = orderLines.get(line.purchaseOrderLineId);
          if (!orderLine) throw new Error("A receipt line does not belong to this purchase order");
          const totalReceived = orderLine.receivedQty.plus(decimal(line.quantity));
          if (totalReceived.greaterThan(orderLine.orderedQty)) {
            throw new Error("Received quantity exceeds the outstanding purchase order quantity");
          }
          return { ...line, orderLine };
        });
        const created = await tx.goodsReceipt.create({
          data: {
            companyId: req.auth!.companyId,
            purchaseOrderId: order.id,
            siteId: site.id,
            receivedById: req.auth!.userId,
            reference: validation.data.reference,
            lines: {
              create: receiptLines.map(({ quantity, orderLine }) => ({
                purchaseOrderLineId: orderLine.id,
                itemId: orderLine.itemId,
                quantity: decimal(quantity),
              })),
            },
          },
          include: { lines: true },
        });
        for (const line of receiptLines) {
          const item = await tx.item.findUniqueOrThrow({ where: { id: line.orderLine.itemId } });
          const receiptLine = created.lines.find((candidate) => candidate.purchaseOrderLineId === line.orderLine.id)!;
          await createMovement(tx, {
            companyId: req.auth!.companyId,
            siteId: site.id,
            itemId: item.id,
            userId: req.auth!.userId,
            movementType: "RECEIPT",
            direction: "IN",
            quantity: decimal(line.quantity),
            referenceType: "GOODS_RECEIPT",
            referenceId: created.id,
            idempotencyKey: `receipt:${receiptLine.id}`,
            notes: validation.data.reference ?? `Receipt for ${order.orderNumber}`,
          });
          await tx.purchaseOrderLine.update({
            where: { id: line.orderLine.id },
            data: { receivedQty: { increment: decimal(line.quantity) } },
          });
        }
        const updatedLines = await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId: order.id } });
        const fullyReceived = updatedLines.every((line) => line.receivedQty.greaterThanOrEqualTo(line.orderedQty));
        const partiallyReceived = updatedLines.some((line) => line.receivedQty.greaterThan(0));
        await tx.purchaseOrder.update({
          where: { id: order.id },
          data: { status: fullyReceived ? "RECEIVED" : partiallyReceived ? "PARTIALLY_RECEIVED" : "OPEN" },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "GOODS_RECEIVED",
          entityType: "GoodsReceipt",
          entityId: created.id,
          summary: `Received goods for order ${order.orderNumber} at ${site.code}`,
        });
        return created;
      }, { isolationLevel: "Serializable" });
      return res.status(201).json({ success: true, receipt });
    } catch (error) {
      if (error instanceof Error && [
        "Purchase order is unavailable for receiving",
        "Each purchase order line may only appear once per receipt",
        "A receipt line does not belong to this purchase order",
        "Received quantity exceeds the outstanding purchase order quantity",
        "An active site in this organisation is required",
        "You do not have access to the selected site",
      ].includes(error.message)) {
        return res.status(400).json({ success: false, message: error.message });
      }
      console.error("Goods receipt error:", error);
      return res.status(500).json({ success: false, message: "Unable to receive goods" });
    }
  });

  router.get("/transfers", requirePermission("transfers:read"), async (req, res) => {
    const transfers = await prisma.stockTransfer.findMany({
      where: { companyId: req.auth!.companyId },
      orderBy: { createdAt: "desc" },
      include: {
        sourceSite: { select: { id: true, name: true, code: true } },
        destinationSite: { select: { id: true, name: true, code: true } },
        lines: { include: { item: { select: { id: true, sku: true, name: true, unit: true } } } },
      },
    });
    return res.json({ success: true, transfers });
  });

  router.post("/transfers", requirePermission("transfers:write"), async (req, res) => {
    const validation = transferSchema.safeParse(req.body);
    if (!validation.success) return res.status(400).json({ success: false, message: "Invalid transfer", errors: validation.error.flatten() });
    const input = validation.data;
    if (input.sourceSiteId === input.destinationSiteId) return res.status(400).json({ success: false, message: "Source and destination sites must be different" });
    if (new Set(input.lines.map((line) => line.itemId)).size !== input.lines.length) return res.status(400).json({ success: false, message: "Each item may only appear once per transfer" });
    try {
      const transfer = await prisma.$transaction(async (tx) => {
        await Promise.all([
          assertSiteAccess(tx, req.auth!, input.sourceSiteId),
          assertSiteAccess(tx, req.auth!, input.destinationSiteId),
          assertActiveItems(tx, req.auth!.companyId, input.lines.map((line) => line.itemId)),
        ]);
        const created = await tx.stockTransfer.create({
          data: {
            companyId: req.auth!.companyId,
            reference: input.reference,
            sourceSiteId: input.sourceSiteId,
            destinationSiteId: input.destinationSiteId,
            createdById: req.auth!.userId,
            lines: {
              create: input.lines.map((line) => ({ itemId: line.itemId, quantity: decimal(line.quantity) })),
            },
          },
          include: { lines: { include: { item: true } }, sourceSite: true, destinationSite: true },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "TRANSFER_CREATED",
          entityType: "StockTransfer",
          entityId: created.id,
          summary: `Created transfer ${created.reference}`,
        });
        return created;
      });
      return res.status(201).json({ success: true, transfer });
    } catch (error) {
      if (isUniqueConstraintError(error)) return res.status(409).json({ success: false, message: "Transfer reference already exists" });
      if (error instanceof Error && (error.message.startsWith("An active") || error.message.startsWith("One or more") || error.message === "Each item may only appear once")) return res.status(400).json({ success: false, message: error.message });
      console.error("Transfer creation error:", error);
      return res.status(500).json({ success: false, message: "Unable to create transfer" });
    }
  });

  router.post("/transfers/:transferId/dispatch", requirePermission("transfers:dispatch"), async (req, res) => {
    try {
      const transfer = await prisma.$transaction(async (tx) => {
        const current = await tx.stockTransfer.findFirst({
          where: { id: req.params.transferId, companyId: req.auth!.companyId },
          include: { lines: true },
        });
        if (!current || current.status !== "DRAFT") throw new Error("Only draft transfers can be dispatched");
        await assertSiteAccess(tx, req.auth!, current.sourceSiteId);
        await assertSiteAccess(tx, req.auth!, current.destinationSiteId);
        for (const line of current.lines) {
          const available = await getStockBalance(tx, req.auth!.companyId, current.sourceSiteId, line.itemId);
          if (available.lessThan(line.quantity)) {
            const item = await tx.item.findUniqueOrThrow({ where: { id: line.itemId } });
            throw new Error(`Insufficient stock for ${item.sku}; available ${available.toString()}`);
          }
        }
        for (const line of current.lines) {
          await createMovement(tx, {
            companyId: req.auth!.companyId,
            siteId: current.sourceSiteId,
            itemId: line.itemId,
            userId: req.auth!.userId,
            movementType: "TRANSFER_OUT",
            direction: "OUT",
            quantity: line.quantity,
            referenceType: "STOCK_TRANSFER",
            referenceId: current.id,
            idempotencyKey: `transfer-out:${line.id}`,
            notes: `Dispatched ${current.reference}`,
          });
        }
        const updated = await tx.stockTransfer.update({
          where: { id: current.id },
          data: { status: "IN_TRANSIT", dispatchedAt: new Date() },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "TRANSFER_DISPATCHED",
          entityType: "StockTransfer",
          entityId: current.id,
          summary: `Dispatched transfer ${current.reference}`,
        });
        return updated;
      }, { isolationLevel: "Serializable" });
      return res.json({ success: true, transfer });
    } catch (error) {
      if (error instanceof Error && (
        error.message === "Only draft transfers can be dispatched" ||
        error.message.startsWith("Insufficient stock") ||
        error.message.startsWith("An active") ||
        error.message === "You do not have access to the selected site"
      )) return res.status(409).json({ success: false, message: error.message });
      console.error("Transfer dispatch error:", error);
      return res.status(500).json({ success: false, message: "Unable to dispatch transfer" });
    }
  });

  router.post("/transfers/:transferId/receive", requirePermission("transfers:receive"), async (req, res) => {
    const validation = receiveTransferSchema.safeParse(req.body);
    if (!validation.success) return res.status(400).json({ success: false, message: "Invalid transfer receipt", errors: validation.error.flatten() });
    try {
      const transfer = await prisma.$transaction(async (tx) => {
        const current = await tx.stockTransfer.findFirst({
          where: { id: req.params.transferId, companyId: req.auth!.companyId },
          include: { lines: true },
        });
        if (!current || !["IN_TRANSIT", "PARTIALLY_RECEIVED"].includes(current.status)) {
          throw new Error("Transfer is not available for receiving");
        }
        const ids = new Set(validation.data.lines.map((line) => line.transferLineId));
        if (ids.size !== validation.data.lines.length) throw new Error("Each transfer line may only appear once per receipt");
        for (const receiptLine of validation.data.lines) {
          const line = current.lines.find((entry) => entry.id === receiptLine.transferLineId);
          if (!line) throw new Error("A received line does not belong to this transfer");
          if (line.receivedQty.plus(decimal(receiptLine.quantity)).greaterThan(line.quantity)) {
            throw new Error("Received quantity exceeds dispatched quantity");
          }
        }
        await assertSiteAccess(tx, req.auth!, current.destinationSiteId);
        for (const receiptLine of validation.data.lines) {
          const line = current.lines.find((entry) => entry.id === receiptLine.transferLineId)!;
          await createMovement(tx, {
            companyId: req.auth!.companyId,
            siteId: current.destinationSiteId,
            itemId: line.itemId,
            userId: req.auth!.userId,
            movementType: "TRANSFER_IN",
            direction: "IN",
            quantity: decimal(receiptLine.quantity),
            referenceType: "STOCK_TRANSFER",
            referenceId: current.id,
            idempotencyKey: `transfer-in:${line.id}:${line.receivedQty.toString()}`,
            notes: `Received transfer ${current.reference}`,
          });
          await tx.stockTransferLine.update({
            where: { id: line.id },
            data: { receivedQty: { increment: decimal(receiptLine.quantity) } },
          });
        }
        const updatedLines = await tx.stockTransferLine.findMany({ where: { transferId: current.id } });
        const complete = updatedLines.every((line) => line.receivedQty.greaterThanOrEqualTo(line.quantity));
        const updated = await tx.stockTransfer.update({
          where: { id: current.id },
          data: { status: complete ? "RECEIVED" : "PARTIALLY_RECEIVED" },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "TRANSFER_RECEIVED",
          entityType: "StockTransfer",
          entityId: current.id,
          summary: `Received part of transfer ${current.reference}`,
        });
        return updated;
      }, { isolationLevel: "Serializable" });
      return res.json({ success: true, transfer });
    } catch (error) {
      if (error instanceof Error && [
        "Transfer is not available for receiving",
        "Each transfer line may only appear once per receipt",
        "A received line does not belong to this transfer",
        "Received quantity exceeds dispatched quantity",
        "An active site in this organisation is required",
        "You do not have access to the selected site",
      ].includes(error.message)) return res.status(409).json({ success: false, message: error.message });
      console.error("Transfer receiving error:", error);
      return res.status(500).json({ success: false, message: "Unable to receive transfer" });
    }
  });

  router.get("/stock-counts", requirePermission("counts:read"), async (req, res) => {
    const counts = await prisma.stockCount.findMany({
      where: { companyId: req.auth!.companyId },
      orderBy: { createdAt: "desc" },
      include: {
        site: { select: { id: true, name: true, code: true } },
        lines: { include: { item: { select: { id: true, sku: true, name: true, unit: true } } } },
      },
    });
    return res.json({ success: true, stockCounts: counts });
  });

  router.post("/stock-counts", requirePermission("counts:write"), async (req, res) => {
    const validation = countSchema.safeParse(req.body);
    if (!validation.success) return res.status(400).json({ success: false, message: "Invalid stock count", errors: validation.error.flatten() });
    if (new Set(validation.data.lines.map((line) => line.itemId)).size !== validation.data.lines.length) return res.status(400).json({ success: false, message: "Each item may only appear once in a count" });
    try {
      const count = await prisma.$transaction(async (tx) => {
        const site = await assertSiteAccess(tx, req.auth!, validation.data.siteId);
        const items = await assertActiveItems(tx, req.auth!.companyId, validation.data.lines.map((line) => line.itemId));
        const created = await tx.stockCount.create({
          data: {
            companyId: req.auth!.companyId,
            siteId: site.id,
            reference: validation.data.reference,
            createdById: req.auth!.userId,
            lines: {
              create: await Promise.all(validation.data.lines.map(async (line) => ({
                itemId: line.itemId,
                countedQty: decimal(line.countedQty),
                expectedQty: await getStockBalance(tx, req.auth!.companyId, site.id, line.itemId),
              }))),
            },
          },
          include: { lines: { include: { item: true } }, site: true },
        });
        const itemNames = new Map(items.map((item) => [item.id, item.name]));
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "STOCK_COUNT_CREATED",
          entityType: "StockCount",
          entityId: created.id,
          summary: `Created count ${created.reference} at ${site.code} with ${itemNames.size} items`,
        });
        return created;
      });
      return res.status(201).json({ success: true, stockCount: count });
    } catch (error) {
      if (isUniqueConstraintError(error)) return res.status(409).json({ success: false, message: "Count reference already exists" });
      if (error instanceof Error && (
        error.message.startsWith("An active") ||
        error.message.startsWith("One or more") ||
        error.message === "Each item may only appear once" ||
        error.message === "You do not have access to the selected site"
      )) return res.status(400).json({ success: false, message: error.message });
      console.error("Stock count creation error:", error);
      return res.status(500).json({ success: false, message: "Unable to create stock count" });
    }
  });

  router.post("/stock-counts/:countId/submit", requirePermission("counts:write"), async (req, res) => {
    const count = await prisma.stockCount.findFirst({
      where: { id: req.params.countId, companyId: req.auth!.companyId },
    });
    if (!count) return res.status(404).json({ success: false, message: "Stock count not found" });
    if (count.status !== "DRAFT") return res.status(409).json({ success: false, message: "Only draft counts can be submitted" });
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.stockCount.update({
        where: { id: count.id },
        data: { status: "SUBMITTED", submittedAt: new Date() },
      });
      await writeAudit(tx, {
        companyId: req.auth!.companyId,
        actorUserId: req.auth!.userId,
        action: "STOCK_COUNT_SUBMITTED",
        entityType: "StockCount",
        entityId: count.id,
        summary: `Submitted stock count ${count.reference} for approval`,
      });
      return result;
    });
    return res.json({ success: true, stockCount: updated });
  });

  router.post("/stock-counts/:countId/approve", requirePermission("counts:approve"), async (req, res) => {
    try {
      const count = await prisma.$transaction(async (tx) => {
        const current = await tx.stockCount.findFirst({
          where: { id: req.params.countId, companyId: req.auth!.companyId },
          include: { lines: true },
        });
        if (!current || current.status !== "SUBMITTED") throw new Error("Only submitted counts can be approved");
        const site = await assertActiveSite(tx, req.auth!.companyId, current.siteId);
        for (const line of current.lines) {
          const currentQty = await getStockBalance(
            tx,
            req.auth!.companyId,
            site.id,
            line.itemId,
          );
          const difference = line.countedQty.minus(currentQty);
          if (difference.isZero()) continue;
          await createMovement(tx, {
            companyId: req.auth!.companyId,
            siteId: site.id,
            itemId: line.itemId,
            userId: req.auth!.userId,
            movementType: "COUNT_ADJUSTMENT",
            direction: difference.greaterThan(0) ? "IN" : "OUT",
            quantity: difference.abs(),
            referenceType: "STOCK_COUNT",
            referenceId: current.id,
            idempotencyKey: `count:${current.id}:${line.id}`,
            notes: `Approved reconciliation for ${current.reference}`,
          });
        }
        const updated = await tx.stockCount.update({
          where: { id: current.id },
          data: { status: "APPROVED", approvedById: req.auth!.userId, approvedAt: new Date() },
        });
        await writeAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "STOCK_COUNT_APPROVED",
          entityType: "StockCount",
          entityId: current.id,
          summary: `Approved stock count ${current.reference} and posted reconciliation`,
        });
        return updated;
      }, { isolationLevel: "Serializable" });
      return res.json({ success: true, stockCount: count });
    } catch (error) {
      if (error instanceof Error && (
        error.message === "Only submitted counts can be approved" ||
        error.message === "An active site in this organisation is required" ||
        error.message === "You do not have access to the selected site"
      )) return res.status(409).json({ success: false, message: error.message });
      console.error("Stock count approval error:", error);
      return res.status(500).json({ success: false, message: "Unable to approve stock count" });
    }
  });

  router.post("/stock-counts/:countId/reject", requirePermission("counts:approve"), async (req, res) => {
    const count = await prisma.stockCount.findFirst({
      where: { id: req.params.countId, companyId: req.auth!.companyId },
    });
    if (!count) return res.status(404).json({ success: false, message: "Stock count not found" });
    if (count.status !== "SUBMITTED") return res.status(409).json({ success: false, message: "Only submitted counts can be rejected" });
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.stockCount.update({
        where: { id: count.id },
        data: { status: "REJECTED" },
      });
      await writeAudit(tx, {
        companyId: req.auth!.companyId,
        actorUserId: req.auth!.userId,
        action: "STOCK_COUNT_REJECTED",
        entityType: "StockCount",
        entityId: count.id,
        summary: `Rejected stock count ${count.reference}`,
      });
      return result;
    });
    return res.json({ success: true, stockCount: updated });
  });

  return router;
}
