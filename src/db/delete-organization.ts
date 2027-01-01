// Deletes a suite organization's flags, services, audit log, settings and sessions (dbqm45/pdi
// docs/plan-usuwanie-organizacji.md, step 3). The suite's operator runs it in the API's container, after DI Identity's
// `org freeze` and before its `org delete`:
//   node dist/db/delete-organization.js <alias> --dry-run
//   node dist/db/delete-organization.js <alias> --confirm <alias>
// It prints one JSON line of counts (no names, no data) and refuses the default organization (OIDC_ORGANIZATION).
// Exit codes: 0 done (also when nothing was left), 2 refused.
import { pathToFileURL } from "node:url";
import { PrismaClient } from "../generated/prisma/client.js";
import { prismaOptions } from "../prisma/prisma.service.js";
import { deleteOrganization, OrganizationRemovalRefused } from "../organization.js";

type Db = Parameters<typeof deleteOrganization>[0];

const USAGE = "usage: delete-organization.js <alias> --dry-run | --confirm <alias>";

/** Runs the command; returns its exit code. */
export async function run(
  args: string[],
  { db, env, out, err }: { db: Db; env: NodeJS.ProcessEnv; out: (line: string) => void; err: (line: string) => void },
): Promise<number> {
  const [alias, ...rest] = args;
  const dryRun = rest.length === 1 && rest[0] === "--dry-run";
  const confirm = rest.length === 2 && rest[0] === "--confirm" ? rest[1] : undefined;
  if (!alias || alias.startsWith("--") || (!dryRun && confirm === undefined)) {
    err(`✗ ${USAGE}`);
    return 2;
  }
  if (!dryRun && confirm !== alias) {
    err(`✗ --confirm must repeat the alias: --confirm ${alias}`);
    return 2;
  }
  try {
    const removed = await deleteOrganization(db, alias, { dryRun, defaultOrganization: env.OIDC_ORGANIZATION?.trim() });
    out(JSON.stringify({ organization: alias, dryRun, ...removed }));
    if (!dryRun && Object.values(removed).every((n) => n === 0)) err(`✓ nothing of ${alias} was left in DI Release Control`);
    return 0;
  } catch (e) {
    if (e instanceof OrganizationRemovalRefused) {
      err(`✗ ${e.message}`);
      return 2;
    }
    throw e;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const prisma = new PrismaClient(prismaOptions());
  run(process.argv.slice(2), { db: prisma, env: process.env, out: (l) => console.log(l), err: (l) => console.error(l) })
    .then((code) => (process.exitCode = code))
    .catch((e: Error) => {
      console.error(`✗ ${e.message}`);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
