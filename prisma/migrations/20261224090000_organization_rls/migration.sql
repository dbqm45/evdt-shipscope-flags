-- Row-Level Security per organization (docs/plan-wielodostepnosc.md, step 2). The API names its organization in each
-- transaction (set_config('app.organization', <alias>, true), src/organization.ts); PostgreSQL then shows and accepts
-- only that organization's rows, so a query that forgets its organization finds nothing instead of another
-- organization's data. FORCE applies the policies to the tables' owner too (the API's role on the suite server); a
-- superuser bypasses them, which is why the tests run the API under a role of its own (test/global-setup.ts).
--
-- NULLIF: a transaction-local setting reads as '' after its transaction on the same connection, and '' marks rows
-- without an organization, which only the code that writes or claims them may see (app.unowned).

-- Tables with an organization column.
ALTER TABLE "Service" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE "Flag" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE "FlagServiceBinding" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE "AuditLogEntry" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE "NotificationSettings" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE "RuleSettings" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

CREATE POLICY "organization_rows" ON "Service"
  USING ("organization" = NULLIF(current_setting('app.organization', true), ''))
  WITH CHECK ("organization" = NULLIF(current_setting('app.organization', true), ''));
CREATE POLICY "organization_rows" ON "Flag"
  USING ("organization" = NULLIF(current_setting('app.organization', true), ''))
  WITH CHECK ("organization" = NULLIF(current_setting('app.organization', true), ''));
CREATE POLICY "organization_rows" ON "FlagServiceBinding"
  USING ("organization" = NULLIF(current_setting('app.organization', true), ''))
  WITH CHECK ("organization" = NULLIF(current_setting('app.organization', true), ''));
CREATE POLICY "organization_rows" ON "AuditLogEntry"
  USING ("organization" = NULLIF(current_setting('app.organization', true), ''))
  WITH CHECK ("organization" = NULLIF(current_setting('app.organization', true), ''));
CREATE POLICY "organization_rows" ON "NotificationSettings"
  USING ("organization" = NULLIF(current_setting('app.organization', true), ''))
  WITH CHECK ("organization" = NULLIF(current_setting('app.organization', true), ''));
CREATE POLICY "organization_rows" ON "RuleSettings"
  USING ("organization" = NULLIF(current_setting('app.organization', true), ''))
  WITH CHECK ("organization" = NULLIF(current_setting('app.organization', true), ''));

-- Rows without an organization: written by db:seed/db:import and given an owner at start-up (assignUnownedRows).
-- Claiming one is an UPDATE that this policy lets read and "organization_rows" lets write.
CREATE POLICY "unowned_rows" ON "Service"
  USING ("organization" = '' AND current_setting('app.unowned', true) = 'on')
  WITH CHECK ("organization" = '' AND current_setting('app.unowned', true) = 'on');
CREATE POLICY "unowned_rows" ON "Flag"
  USING ("organization" = '' AND current_setting('app.unowned', true) = 'on')
  WITH CHECK ("organization" = '' AND current_setting('app.unowned', true) = 'on');
CREATE POLICY "unowned_rows" ON "FlagServiceBinding"
  USING ("organization" = '' AND current_setting('app.unowned', true) = 'on')
  WITH CHECK ("organization" = '' AND current_setting('app.unowned', true) = 'on');
CREATE POLICY "unowned_rows" ON "AuditLogEntry"
  USING ("organization" = '' AND current_setting('app.unowned', true) = 'on')
  WITH CHECK ("organization" = '' AND current_setting('app.unowned', true) = 'on');
CREATE POLICY "unowned_rows" ON "NotificationSettings"
  USING ("organization" = '' AND current_setting('app.unowned', true) = 'on')
  WITH CHECK ("organization" = '' AND current_setting('app.unowned', true) = 'on');
CREATE POLICY "unowned_rows" ON "RuleSettings"
  USING ("organization" = '' AND current_setting('app.unowned', true) = 'on')
  WITH CHECK ("organization" = '' AND current_setting('app.unowned', true) = 'on');

-- Reading across organizations, never writing: which service a credential belongs to (the consumer route learns the
-- organization from it), whether the database is empty (db:seed), which organizations have old audit entries.
CREATE POLICY "read_all_organizations" ON "Service" FOR SELECT
  USING (current_setting('app.all_organizations', true) = 'on');
CREATE POLICY "read_all_organizations" ON "Flag" FOR SELECT
  USING (current_setting('app.all_organizations', true) = 'on');
CREATE POLICY "read_all_organizations" ON "AuditLogEntry" FOR SELECT
  USING (current_setting('app.all_organizations', true) = 'on');

-- Tables without the column follow their parent: a row is visible when its flag or service is (the subquery is
-- itself under the parent's policies).
ALTER TABLE "FlagEnvironment" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE "ServiceCheckIn" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY "parent_rows" ON "FlagEnvironment"
  USING (EXISTS (SELECT 1 FROM "Flag" f WHERE f."id" = "flagId"))
  WITH CHECK (EXISTS (SELECT 1 FROM "Flag" f WHERE f."id" = "flagId"));
CREATE POLICY "parent_rows" ON "ServiceCheckIn"
  USING (EXISTS (SELECT 1 FROM "Service" s WHERE s."id" = "serviceId"))
  WITH CHECK (EXISTS (SELECT 1 FROM "Service" s WHERE s."id" = "serviceId"));
