import { execFileSync } from "node:child_process";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { prismaOptions } from "../src/prisma/prisma.service.js";
import { APP_ROLE } from "./app-role.js";

/** Brings the test database up to the current migrations once per run (fast when it already is), then lets the app's role use it. */
export default async function setup(): Promise<void> {
  try {
    process.loadEnvFile(".env");
  } catch {
    // no .env file
  }
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return; // database tests fail with a clear message (test/db.ts); the others still run
  try {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  } catch (err) {
    // Vitest fails to print errors thrown here (a source-map bug: "code.charCodeAt is not a function", "No test files
    // found"), so the reason goes to stderr first and the error carries no stack to map.
    const output = String((err as { stderr?: Buffer }).stderr ?? "").trim() || (err as Error).message;
    let where = "TEST_DATABASE_URL";
    try {
      where = `TEST_DATABASE_URL (${new URL(url).host})`;
    } catch {
      // not a URL: Prisma's message says why
    }
    const message = `Could not apply the migrations to ${where}. Is the database running (docker compose up -d db)?\n${output}`;
    console.error(`\n${message}\n`);
    const failure = new Error(message);
    failure.stack = message;
    throw failure;
  }
  await grantAppRole(url);
}

/** Creates the app's role (no superuser, no BYPASSRLS) when missing and lets it read and write every table. */
async function grantAppRole(url: string): Promise<void> {
  const prisma = new PrismaClient(prismaOptions(url));
  try {
    await prisma.$executeRawUnsafe(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN
        CREATE ROLE ${APP_ROLE} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${APP_ROLE}';
      END IF;
    END $$`);
    await prisma.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${APP_ROLE}`);
    await prisma.$executeRawUnsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_ROLE}`);
    await prisma.$executeRawUnsafe(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${APP_ROLE}`);
  } finally {
    await prisma.$disconnect();
  }
}
