// The tests connect twice: as TEST_DATABASE_URL's user (a superuser: it applies the migrations, truncates and writes
// fixtures, past row-level security) and, for the app under test, as a role of its own without those rights, as the
// API runs on the suite server. A superuser bypasses row-level security, so only that role shows the policies work.

/** The role the app under test connects as (test/global-setup.ts creates it). */
export const APP_ROLE = "shipscope_flags_app";

/** TEST_DATABASE_URL with the app's role in place of its user. */
export function appDatabaseUrl(testUrl: string): string {
  const url = new URL(testUrl);
  url.username = APP_ROLE;
  url.password = APP_ROLE;
  return url.toString();
}
