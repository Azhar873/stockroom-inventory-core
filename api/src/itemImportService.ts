import { Prisma, PrismaClient } from "@prisma/client";
import type { ItemImportJobData } from "./itemImportQueue.js";

export type ItemImportStatus =
  | "QUEUED"
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED";

export type ItemImportRowResult = {
  row: number;
  sku: string;
  status: "loaded" | "corrected" | "skipped";
  corrections: string[];
  reason: string | null;
};

type CsvRow = { line: number; values: string[] };

export class ItemImportValidationError extends Error {}

function parseCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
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
      values.push(value);
      value = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      values.push(value);
      if (values.some((entry) => entry.trim().length > 0)) {
        rows.push({ line: rowLine, values });
      }
      values = [];
      value = "";
      line += 1;
      rowLine = line;
    } else {
      value += character;
    }
  }

  if (quoted) throw new ItemImportValidationError("CSV contains an unclosed quoted field");
  values.push(value);
  if (values.some((entry) => entry.trim().length > 0)) {
    rows.push({ line: rowLine, values });
  }
  return rows;
}

export function storedRows(value: Prisma.JsonValue): ItemImportRowResult[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is Prisma.JsonObject => (
    typeof row === "object" && row !== null && !Array.isArray(row)
  )).map((row) => ({
    row: Number(row.row),
    sku: typeof row.sku === "string" ? row.sku : "",
    status: row.status === "loaded" || row.status === "corrected"
      ? row.status
      : "skipped",
    corrections: Array.isArray(row.corrections)
      ? row.corrections.filter((entry): entry is string => typeof entry === "string")
      : [],
    reason: typeof row.reason === "string" ? row.reason : null,
  }));
}

export async function processItemImport(
  prisma: PrismaClient,
  input: ItemImportJobData,
) {
  const existingImport = await prisma.itemImport.findFirst({
    where: { id: input.importId, companyId: input.companyId },
  });
  if (!existingImport) throw new Error("Import record not found");
  if (existingImport.status === "COMPLETED") {
    return {
      importId: input.importId,
      status: "COMPLETED" as const,
      totalRows: existingImport.totalRows,
      importedRows: existingImport.importedRows,
      failedRows: existingImport.failedRows,
    };
  }

  await prisma.itemImport.update({
    where: { id: input.importId },
    data: { status: "PROCESSING" },
  });

  try {
    const csvRows = parseCsv(input.csvContent.replace(/^\uFEFF/, ""));
    if (csvRows.length < 2) {
      throw new ItemImportValidationError("CSV must include a header and at least one item row");
    }
    if (csvRows.length > 2001) {
      throw new ItemImportValidationError("CSV is limited to 2,000 item rows");
    }

    const headers = csvRows[0]!.values.map((header) => header.trim().toLowerCase());
    const indexes = new Map(headers.map((header, index) => [header, index]));
    const missing = ["sku", "name", "unit"].filter((header) => !indexes.has(header));
    if (missing.length) {
      const reason = `Missing required columns: ${missing.join(", ")}`;
      const skippedRows: ItemImportRowResult[] = csvRows.slice(1).map((csvRow) => ({
        row: csvRow.line,
        sku: indexes.has("sku")
          ? (csvRow.values[indexes.get("sku")!] ?? "").trim()
          : "",
        status: "skipped",
        corrections: [],
        reason,
      }));
      const record = await prisma.$transaction(async (tx) => {
        const updated = await tx.itemImport.update({
          where: { id: input.importId },
          data: {
            status: "COMPLETED",
            totalRows: skippedRows.length,
            importedRows: 0,
            failedRows: skippedRows.length,
            failureMessage: reason,
            errors: skippedRows.map((row) => ({
              row: row.row,
              sku: row.sku,
              message: reason,
            })),
            rows: skippedRows,
          },
        });
        await tx.auditLog.create({
          data: {
            companyId: input.companyId,
            actorUserId: input.actorUserId,
            action: "ITEM_IMPORT_COMPLETED",
            entityType: "ItemImport",
            entityId: updated.id,
            summary: `Skipped ${skippedRows.length} rows because required CSV columns were missing`,
          },
        });
        return updated;
      });
      return {
        importId: record.id,
        status: record.status,
        totalRows: record.totalRows,
        importedRows: record.importedRows,
        failedRows: record.failedRows,
      };
    }

    const results: ItemImportRowResult[] = [];
    const candidates: Array<{
      row: number;
      sku: string;
      name: string;
      unit: string;
      description: string | null;
      barcode: string | null;
      categoryName: string | null;
      corrections: string[];
    }> = [];
    const seen = new Set<string>();

    for (const csvRow of csvRows.slice(1)) {
      const read = (column: string) => {
        const index = indexes.get(column);
        return index === undefined ? "" : (csvRow.values[index] ?? "");
      };
      const rawSku = read("sku");
      const rawName = read("name");
      const rawUnit = read("unit");
      const rawDescription = read("description");
      const rawBarcode = read("barcode");
      const rawCategory = read("category");
      const sku = rawSku.trim();
      const name = rawName.trim();
      const unit = rawUnit.trim();
      const corrections: string[] = [];
      if (sku !== rawSku) corrections.push("Trimmed SKU whitespace");
      if (name !== rawName) corrections.push("Trimmed name whitespace");
      if (unit !== rawUnit) corrections.push("Trimmed unit whitespace");
      if (rawDescription !== rawDescription.trim()) corrections.push("Trimmed description whitespace");
      if (rawBarcode !== rawBarcode.trim()) corrections.push("Trimmed barcode whitespace");
      if (rawCategory !== rawCategory.trim()) corrections.push("Trimmed category whitespace");

      const reasons: string[] = [];
      if (!sku || sku.length > 80) reasons.push("SKU is required and must be at most 80 characters");
      if (name.length < 2 || name.length > 160) reasons.push("Name must be 2–160 characters");
      if (!unit || unit.length > 30) reasons.push("Unit is required and must be at most 30 characters");

      const key = sku.toUpperCase();
      if (key && seen.has(key)) reasons.push("Duplicate SKU in this file");
      if (key) seen.add(key);

      if (reasons.length) {
        results.push({
          row: csvRow.line,
          sku,
          status: "skipped",
          corrections,
          reason: reasons.join("; "),
        });
        continue;
      }

      candidates.push({
        row: csvRow.line,
        sku,
        name,
        unit,
        description: rawDescription.trim() || null,
        barcode: rawBarcode.trim() || null,
        categoryName: rawCategory.trim() || null,
        corrections,
      });
    }

    const candidateSkus = candidates.map((item) => item.sku);
    const existingItems = candidateSkus.length
      ? await prisma.item.findMany({
          where: {
            companyId: input.companyId,
            sku: { in: candidateSkus, mode: "insensitive" },
          },
          select: { sku: true },
        })
      : [];
    const existingSkus = new Set(existingItems.map((item) => item.sku.toUpperCase()));
    const newCandidates = candidates.filter((item) => {
      if (!existingSkus.has(item.sku.toUpperCase())) return true;
      results.push({
        row: item.row,
        sku: item.sku,
        status: "skipped",
        corrections: item.corrections,
        reason: "SKU already exists in this organisation",
      });
      return false;
    });

    const categoryNames = [...new Set(
      newCandidates.map((item) => item.categoryName).filter((name): name is string => Boolean(name)),
    )];
    const categories = categoryNames.length
      ? await prisma.category.findMany({
          where: {
            companyId: input.companyId,
            isActive: true,
            name: { in: categoryNames, mode: "insensitive" },
          },
        })
      : [];
    const categoryByName = new Map(categories.map((category) => [category.name.toLowerCase(), category]));
    const insertable = newCandidates.filter((item) => {
      if (item.categoryName && !categoryByName.has(item.categoryName.toLowerCase())) {
        results.push({
          row: item.row,
          sku: item.sku,
          status: "skipped",
          corrections: item.corrections,
          reason: `Unknown category "${item.categoryName}"`,
        });
        return false;
      }
      return true;
    });

    const completed = await prisma.$transaction(async (tx) => {
      if (insertable.length) {
        await tx.item.createMany({
          data: insertable.map((item) => ({
            companyId: input.companyId,
            sku: item.sku,
            name: item.name,
            unit: item.unit,
            description: item.description,
            barcode: item.barcode,
            categoryId: item.categoryName
              ? categoryByName.get(item.categoryName.toLowerCase())!.id
              : null,
          })),
          skipDuplicates: true,
        });
        const inserted = await tx.item.findMany({
          where: {
            companyId: input.companyId,
            sku: { in: insertable.map((item) => item.sku), mode: "insensitive" },
          },
          select: { sku: true },
        });
        const insertedSkus = new Set(inserted.map((item) => item.sku.toUpperCase()));
        for (const item of insertable) {
          const created = !existingSkus.has(item.sku.toUpperCase()) && insertedSkus.has(item.sku.toUpperCase());
          results.push({
            row: item.row,
            sku: item.sku,
            status: created && item.corrections.length ? "corrected" : created ? "loaded" : "skipped",
            corrections: item.corrections,
            reason: created ? null : "SKU already exists in this organisation",
          });
        }
      }

      results.sort((left, right) => left.row - right.row);
      const importedRows = results.filter((row) => row.status !== "skipped").length;
      const skippedRows = results.length - importedRows;
      const errors = results
        .filter((row) => row.status === "skipped")
        .map((row) => ({ row: row.row, sku: row.sku, message: row.reason ?? "Skipped" }));
      const record = await tx.itemImport.update({
        where: { id: input.importId },
        data: {
          status: "COMPLETED",
          totalRows: results.length,
          importedRows,
          failedRows: skippedRows,
          errors,
          rows: results,
        },
      });
      await tx.auditLog.create({
        data: {
          companyId: input.companyId,
          actorUserId: input.actorUserId,
          action: "ITEM_IMPORT_COMPLETED",
          entityType: "ItemImport",
          entityId: record.id,
          summary: `Loaded ${importedRows} of ${results.length} item rows`,
        },
      });
      return record;
    });

    return {
      importId: completed.id,
      status: completed.status,
      totalRows: completed.totalRows,
      importedRows: completed.importedRows,
      failedRows: completed.failedRows,
    };
  } catch (error) {
    await prisma.itemImport.update({
      where: { id: input.importId },
      data: { status: "QUEUED", failureMessage: null },
    });
    throw error;
  }
}
