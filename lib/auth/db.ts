import { PrismaClient } from "@prisma/client";

const globalDb = globalThis as unknown as { nexusDb?: PrismaClient };
export const db =
  globalDb.nexusDb ??
  new PrismaClient({
    datasources: {
      db: {
        url: process.env.DATABASE_URL || "file:./nexus.db",
      },
    },
  });

if (process.env.NODE_ENV !== "production") globalDb.nexusDb = db;
export const nexusDb = db;


