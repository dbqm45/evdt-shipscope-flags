import { describe, expect, it } from "vitest";
import type { SignedInUser } from "../types";
import { organizationOptions } from "./organizations";

// The organization switcher (step 4 of docs/plan-wielodostepnosc.md): which organizations the top bar offers.

const ANNA: SignedInUser = {
  username: "a.kowalska",
  name: "Anna Kowalska",
  role: "admin",
  organization: "di",
  organizations: [
    { organization: "acme", role: "viewer" },
    { organization: "di", role: "admin" },
  ],
};

describe("organizationOptions", () => {
  it("ORG-UI-01: a person with roles in several organizations gets each with its role, the current one marked", () => {
    expect(organizationOptions(ANNA)).toEqual([
      { organization: "acme", role: "viewer", current: false },
      { organization: "di", role: "admin", current: true },
    ]);
  });

  it("ORG-UI-02: nothing to switch with one organization, without a session's organizations, in demo mode or for break-glass", () => {
    expect(organizationOptions({ ...ANNA, organizations: [{ organization: "di", role: "admin" }] })).toEqual([]);
    expect(organizationOptions({ username: "a", name: "A", role: "admin" })).toEqual([]);
    expect(organizationOptions(null)).toEqual([]);
    expect(organizationOptions({ ...ANNA, breakGlass: true })).toEqual([]);
  });
});
