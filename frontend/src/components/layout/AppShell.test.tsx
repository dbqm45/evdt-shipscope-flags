import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api/client";
import { useStore } from "../../state/useStore";
import { makeFlag, NOW } from "../../test/factories";
import type { SignedInUser } from "../../types";
import { AppShell } from "./AppShell";
import { initialsOf, NAV_ITEMS, pageFor } from "./nav";

// The suite's shell (F2): the sidebar with the four pages under their old addresses, the person and Sign out, the top
// bar with the crumbs, the demo role picker and the app switcher.

vi.mock("../../state/useStore", () => ({ useStore: vi.fn() }));
vi.mock("../../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/client")>();
  return { ...actual, api: { suiteApps: vi.fn(async () => ({ apps: null })) } };
});

const ADA: SignedInUser = { username: "a.kowalska", name: "Anna Kowalska", role: "admin" };

function renderAt(path: string, store: Record<string, unknown>, onLogout = vi.fn()) {
  vi.mocked(useStore).mockReturnValue({
    flags: [],
    user: null,
    role: "editor",
    currentUser: "m.chen",
    staleThresholdDays: 60,
    demo: false,
    setRole: vi.fn(),
    ...store,
  } as unknown as ReturnType<typeof useStore>);
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AppShell onLogout={onLogout} />}>
          <Route path="*" element={<p>page body</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  return onLogout;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the suite's shell", () => {
  it("SHELL-01: the sidebar lists the canvas's pages, Flags, Services, Rules, Audit log and Notifications, the current one marked", () => {
    renderAt("/audit-log", { user: ADA, role: "admin" });
    const nav = screen.getByRole("navigation", { name: "DI Release Control" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Flags", "/"],
      ["Services", "/services"],
      ["Rules", "/rules"],
      ["Audit log", "/audit-log"],
      ["Notifications", "/notifications"],
    ]);
    expect(links.filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent)).toEqual(["Audit log"]);
    expect(links[3]!.className).toBe("dis-snav is-active");
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(crumbs.textContent).toBe("DI Release Control/Audit log");
    expect(document.title).toBe("DI Release Control — Audit log");
    expect(screen.getByText("page body")).toBeTruthy();
  });

  it("SHELL-02: a signed-in person is shown with their role and signs out; no role picker", () => {
    const onLogout = renderAt("/", { user: ADA, role: "admin" });
    expect(screen.getByText("Anna Kowalska")).toBeTruthy();
    expect(screen.getByText("Admin")).toBeTruthy();
    expect(screen.getByText("AK")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Viewing as" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(api.suiteApps).toHaveBeenCalled();
  });

  it("SHELL-03: in demo mode the role picker sits in the top bar and the banner says the data is a demo", () => {
    const setRole = vi.fn();
    renderAt("/services", { demo: true, setRole });
    const picker = screen.getByRole("group", { name: "Viewing as" });
    const editor = within(picker).getByRole("button", { name: "Editor" });
    expect(editor.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(picker).getByRole("button", { name: "Admin" }));
    expect(setRole).toHaveBeenCalledWith("admin");
    expect(screen.getByRole("status").textContent).toMatch(/Demo data/);
    expect(api.suiteApps).not.toHaveBeenCalled();
  });

  it("SHELL-04: Flags carries the number of flags to review, only when there are some", () => {
    // fully on everywhere for longer than the threshold: a removal candidate
    const stale = makeFlag({ key: "old", on: ["test", "qa", "prod"], changedDaysAgo: 90 });
    renderAt("/", { flags: [stale, makeFlag({ key: "new", changedDaysAgo: 1 })] });
    const flags = screen.getByRole("link", { name: /Flags/ });
    expect(flags.textContent).toBe("Flags1 to review");
    cleanup();
    renderAt("/", { flags: [makeFlag({ key: "new", changedDaysAgo: 1 })] });
    expect(screen.getByRole("link", { name: "Flags" }).textContent).toBe("Flags");
  });

  it("SHELL-05: the page of an address and a person's initials", () => {
    expect(pageFor("/").label).toBe("Flags");
    expect(pageFor("/services").label).toBe("Services");
    expect(pageFor("/rules").label).toBe("Rules");
    expect(pageFor("/notifications").label).toBe("Notifications");
    expect(pageFor("/unknown").label).toBe("Flags");
    expect(NAV_ITEMS).toHaveLength(5);
    expect(initialsOf("Anna Kowalska")).toBe("AK");
    expect(initialsOf("m.chen")).toBe("MC");
    expect(initialsOf("")).toBe("?");
  });

  it("SHELL-ORG-01: a person signed in to several organizations sees the current one in the crumbs, beside their role, and the switcher", () => {
    renderAt("/", {
      user: {
        ...ADA,
        organization: "acme",
        organizations: [
          { organization: "acme", role: "admin" },
          { organization: "di", role: "viewer" },
        ],
      },
      role: "admin",
      switchOrganization: vi.fn(),
    });
    expect(screen.getByRole("navigation", { name: "Breadcrumb" }).textContent).toBe("acme/DI Release Control/Flags");
    expect(screen.getByText("Admin · acme")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Organization" })).toBeTruthy();
  });

  it("SHELL-ORG-02: with one organization the crumbs name it and there is no switcher; demo mode names none", () => {
    renderAt("/", { user: { ...ADA, organization: "di", organizations: [{ organization: "di", role: "admin" }] }, role: "admin" });
    expect(screen.getByRole("navigation", { name: "Breadcrumb" }).textContent).toBe("di/DI Release Control/Flags");
    expect(screen.queryByRole("combobox", { name: "Organization" })).toBeNull();
    cleanup();
    renderAt("/", {});
    expect(screen.getByRole("navigation", { name: "Breadcrumb" }).textContent).toBe("DI Release Control/Flags");
  });
});
