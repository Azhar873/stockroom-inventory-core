import { Queue } from "bullmq";
import { Redis } from "ioredis";

export type ItemImportJobData = {
  importId: string;
  companyId: string;
  actorUserId: string;
  fileName: string | null;
  csvContent: string;
};

export const ITEM_IMPORT_QUEUE = "item-imports";

export function createItemImportQueue(redisUrl: string) {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  connection.on("error", (error: Error) => {
    console.error("BullMQ item import queue connection error:", error);
  });
  const queue = new Queue<ItemImportJobData>(ITEM_IMPORT_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 1_000 },
      removeOnComplete: false,
      removeOnFail: false,
    },
  });

  return {
    queue,
    close: async () => {
      await queue.close();
      await connection.quit();
    },
  };
}
