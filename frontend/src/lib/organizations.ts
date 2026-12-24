import type { OrganizationMembership, SignedInUser } from "../types";

/** One organization the top bar's switcher offers. */
export interface OrganizationOption extends OrganizationMembership {
  current: boolean;
}

/**
 * The organizations a signed-in person may switch between (step 4 of docs/plan-wielodostepnosc.md), each with their
 * role there; empty when there is nothing to choose: one organization, demo mode, break-glass or an older session.
 */
export function organizationOptions(user: SignedInUser | null): OrganizationOption[] {
  const memberships = user && !user.breakGlass ? (user.organizations ?? []) : [];
  if (memberships.length < 2) return [];
  return memberships.map(({ organization, role }) => ({ organization, role, current: organization === user?.organization }));
}
