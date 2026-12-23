import { PrismaClient } from "../src/generated/prisma/client.js";
import { prismaOptions } from "../src/prisma/prisma.service.js";

/**
 * The database for tests (TEST_DATABASE_URL, see .env.example), as its own user: fixtures and truncation, past row-level
 * security. The app under test (PrismaService) and appPrisma() use the app's role instead (test/app-role.ts).
 */
export function testPrisma(): PrismaClient {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Start PostgreSQL (docker compose up -d db) and set it, e.g. " +
        "postgresql://shipscope:shipscope@localhost:5432/shipscope_flags_test (see .env.example).",
    );
  }
  return new PrismaClient(prismaOptions(url));
}

/** The test database as the app's role, under row-level security like the API (DATABASE_URL, set by test/setup-env.ts). */
export function appPrisma(): PrismaClient {
  testPrisma(); // the same message when TEST_DATABASE_URL is missing
  return new PrismaClient(prismaOptions(process.env.DATABASE_URL));
}

export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "AuditLogEntry", "FlagServiceBinding", "FlagEnvironment", "Flag", "Service", "NotificationSettings", "RuleSettings", "Session" RESTART IDENTITY CASCADE',
  );
}
