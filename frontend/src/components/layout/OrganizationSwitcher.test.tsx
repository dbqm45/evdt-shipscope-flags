import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useStore } from "../../state/useStore";
import type { SignedInUser } from "../../types";
import { OrganizationSwitcher } from "./OrganizationSwitcher";

// The organization switcher in the top bar (step 4 of docs/plan-wielodostepnosc.md).

vi.mock("../../state/useStore", () => ({ useStore: vi.fn() }));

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

function renderWith(user: SignedInUser | null, switchOrganization = vi.fn(async () => ({ ok: true }))) {
  vi.mocked(useStore).mockReturnValue({ user, switchOrganization } as unknown as ReturnType<typeof useStore>);
  render(<OrganizationSwitcher />);
  return switchOrganization;
}

afterEach(cleanup);

describe("the organization switcher", () => {
  it("ORG-UI-03: lists the person's organizations with their role there, the current one selected", () => {
    renderWith(ANNA);
    const select = screen.getByRole("combobox", { name: "Organization" });
    expect((select as HTMLSelectElement).value).toBe("di");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["acme — Viewer", "di — Admin"]);
  });

  it("ORG-UI-04: is not shown with one organization or in demo mode", () => {
    renderWith({ ...ANNA, organizations: [{ organization: "di", role: "admin" }] });
    expect(screen.queryByRole("combobox", { name: "Organization" })).toBeNull();
    cleanup();
    renderWith(null);
    expect(screen.queryByRole("combobox", { name: "Organization" })).toBeNull();
  });

  it("ORG-UI-05: choosing another organization asks the store to switch, and waits for it", async () => {
    const switchOrganization = renderWith(
      ANNA,
      vi.fn(() => new Promise<{ ok: boolean }>(() => {})),
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Organization" }), { target: { value: "acme" } });
    expect(switchOrganization).toHaveBeenCalledWith("acme");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Organization" })).toHaveProperty("disabled", true));
  });

  it("ORG-UI-06: a refusal is shown, the current organization stays selected and the switcher works again", async () => {
    renderWith(
      ANNA,
      vi.fn(async () => ({ ok: false, reason: "You are not a member of that organization." })),
    );
    const select = screen.getByRole("combobox", { name: "Organization" }) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "acme" } });
    expect((await screen.findByRole("alert")).textContent).toBe("You are not a member of that organization.");
    expect(select.value).toBe("di");
    expect(select.disabled).toBe(false);
  });
});
