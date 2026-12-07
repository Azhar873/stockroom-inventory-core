import { Worker } from "bullmq";
import { Redis } from "ioredis";
import type { PrismaClient } from "@prisma/client";
import {
  ITEM_IMPORT_QUEUE,
  type ItemImportJobData,
} from "./itemImportQueue.js";
import {
  ItemImportValidationError,
  processItemImport,
} from "./itemImportService.js";

export function createItemImportConsumer(prisma: PrismaClient, redisUrl: string) {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  connection.on("error", (error: Error) => {
    console.error("BullMQ item import worker connection error:", error);
  });
  const worker = new Worker<ItemImportJobData>(
    ITEM_IMPORT_QUEUE,
    async (job) => {
      try {
        const result = await processItemImport(prisma, job.data);
        await job.updateData({ ...job.data, csvContent: "" });
        console.log(
          `Item import ${result.importId}: ${result.totalRows} rows, ${result.importedRows} loaded or corrected, ${result.failedRows} skipped`,
        );
        return result;
      } catch (error) {
        const isValidationError = error instanceof ItemImportValidationError;
        const isFinalAttempt = isValidationError ||
          job.attemptsMade + 1 >= Number(job.opts.attempts ?? 1);
        if (isFinalAttempt) {
          await job.updateData({ ...job.data, csvContent: "" });
        }
        await prisma.itemImport.update({
          where: { id: job.data.importId },
          data: isFinalAttempt
            ? {
                status: "FAILED",
                failureMessage: error instanceof Error ? error.message : "Import failed",
              }
            : { status: "QUEUED", failureMessage: null },
        });
        if (isValidationError) {
          return {
            importId: job.data.importId,
            status: "FAILED" as const,
            totalRows: 0,
            importedRows: 0,
            failedRows: 0,
          };
        }
        throw error;
      }
    },
    { connection },
  );

  worker.on("completed", (job) => {
    console.log(`Item import ${job.data.importId} completed`);
  });
  worker.on("failed", (job, error) => {
    console.error(`Item import ${job?.data.importId ?? "unknown"} failed:`, error);
  });
  worker.on("error", (error) => {
    console.error("BullMQ item import worker error:", error);
  });

  return {
    worker,
    close: async () => {
      await worker.close();
      await connection.quit();
    },
  };
}
