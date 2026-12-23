-- Organizations (docs/plan-wielodostepnosc.md, step 1). Every row of a flag, service, binding, audit entry and the two
-- settings tables belongs to one suite organization. Rows that exist already get "" here; the API gives them its
-- default organization at start-up (src/organization.ts), because a migration cannot know which one that is.

-- The bindings' foreign keys are replaced by composite ones below.
ALTER TABLE "FlagServiceBinding" DROP CONSTRAINT "FlagServiceBinding_flagId_fkey";
ALTER TABLE "FlagServiceBinding" DROP CONSTRAINT "FlagServiceBinding_serviceId_fkey";

-- A key is unique within an organization, no longer in the whole database.
DROP INDEX "Flag_key_key";
DROP INDEX "Service_key_key";

ALTER TABLE "Service" ADD COLUMN "organization" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Flag" ADD COLUMN "organization" TEXT NOT NULL DEFAULT '';
ALTER TABLE "FlagServiceBinding" ADD COLUMN "organization" TEXT NOT NULL DEFAULT '';
ALTER TABLE "AuditLogEntry" ADD COLUMN "organization" TEXT NOT NULL DEFAULT '';

-- The settings tables had one row (id = 1); it keeps its values as the row of organization "".
ALTER TABLE "NotificationSettings" ADD COLUMN "organization" TEXT NOT NULL DEFAULT '';
ALTER TABLE "NotificationSettings" DROP CONSTRAINT "NotificationSettings_pkey", DROP COLUMN "id",
  ADD CONSTRAINT "NotificationSettings_pkey" PRIMARY KEY ("organization");
ALTER TABLE "RuleSettings" ADD COLUMN "organization" TEXT NOT NULL DEFAULT '';
ALTER TABLE "RuleSettings" DROP CONSTRAINT "RuleSettings_pkey", DROP COLUMN "id",
  ADD CONSTRAINT "RuleSettings_pkey" PRIMARY KEY ("organization");

-- New rows must name their organization: no default from here on.
ALTER TABLE "Service" ALTER COLUMN "organization" DROP DEFAULT;
ALTER TABLE "Flag" ALTER COLUMN "organization" DROP DEFAULT;
ALTER TABLE "FlagServiceBinding" ALTER COLUMN "organization" DROP DEFAULT;
ALTER TABLE "AuditLogEntry" ALTER COLUMN "organization" DROP DEFAULT;
ALTER TABLE "NotificationSettings" ALTER COLUMN "organization" DROP DEFAULT;
ALTER TABLE "RuleSettings" ALTER COLUMN "organization" DROP DEFAULT;

CREATE INDEX "AuditLogEntry_organization_timestamp_idx" ON "AuditLogEntry"("organization", "timestamp");
CREATE UNIQUE INDEX "Flag_organization_key_key" ON "Flag"("organization", "key");
CREATE UNIQUE INDEX "Flag_id_organization_key" ON "Flag"("id", "organization");
CREATE UNIQUE INDEX "Service_organization_key_key" ON "Service"("organization", "key");
CREATE UNIQUE INDEX "Service_id_organization_key" ON "Service"("id", "organization");

-- A binding joins a flag and a service of the same organization: both keys include it.
ALTER TABLE "FlagServiceBinding" ADD CONSTRAINT "FlagServiceBinding_flagId_organization_fkey"
  FOREIGN KEY ("flagId", "organization") REFERENCES "Flag"("id", "organization") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FlagServiceBinding" ADD CONSTRAINT "FlagServiceBinding_serviceId_organization_fkey"
  FOREIGN KEY ("serviceId", "organization") REFERENCES "Service"("id", "organization") ON DELETE RESTRICT ON UPDATE CASCADE;
