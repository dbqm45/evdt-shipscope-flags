-- Step 3 of docs/plan-wielodostepnosc.md: a session works in one organization and knows the others the person may
-- switch to. Sessions started before this have neither and work in the default organization.
ALTER TABLE "Session" ADD COLUMN "organization" TEXT,
ADD COLUMN "organizations" JSONB;
