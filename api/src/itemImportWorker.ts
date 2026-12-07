import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { createItemImportConsumer } from "./itemImportConsumer.js";

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;

if (!databaseUrl) throw new Error("DATABASE_URL is missing");
if (!redisUrl) throw new Error("REDIS_URL is missing");

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});
const consumer = createItemImportConsumer(prisma, redisUrl);

console.log("StockRoom item import worker is running");

async function shutdown() {
  await consumer.close();
  await prisma.$disconnect();
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
