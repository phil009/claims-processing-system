import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { serverEnv } from "./env";

/** A client usable inside or outside a transaction. Repositories accept this. */
export type Db = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient(): PrismaClient {
  const adapter = new PrismaPg({ connectionString: serverEnv().DATABASE_URL });
  // Query logging is deliberately off: query parameters can contain personal data.
  return new PrismaClient({
    adapter,
    log: ["warn", "error"],
    errorFormat: "minimal", // fuller formats quote the query's values, which can be personal data
    // Prisma gives up on a busy or cold connection after 2s by default, which is too eager.
    transactionOptions: { maxWait: 5_000, timeout: 10_000 },
  });
}

/** One pool per process; reused across hot reloads in development. */
export function getPrisma(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = createClient();
  }
  return globalForPrisma.prisma;
}
