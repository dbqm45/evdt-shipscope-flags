import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "./App";

vi.mock("./components/layout/AppShell", async () => {
  const { Outlet } = await import("react-router-dom");
  return { AppShell: () => <Outlet /> };
});
vi.mock("./pages/DashboardPage", () => ({ DashboardPage: () => <p>flags page</p> }));
vi.mock("./pages/ServicesPage", () => ({ ServicesPage: () => <p>services page</p> }));
vi.mock("./pages/RulesPage", () => ({ RulesPage: () => <p>rules page</p> }));
vi.mock("./pages/AuditLogPage", () => ({ AuditLogPage: () => <p>audit page</p> }));
vi.mock("./pages/NotificationsPage", () => ({ NotificationsPage: () => <p>notifications page</p> }));

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes onLogout={vi.fn()} />
      <Where />
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe("the pages' addresses", () => {
  it.each([
    ["/rules", "rules page"],
    ["/notifications", "notifications page"],
    ["/audit-log", "audit page"],
  ])("ROUTES-01: %s shows its page", (path, text) => {
    renderAt(path);
    screen.getByText(text);
  });

  it("ROUTES-02: the old Settings address leads to Rules", () => {
    renderAt("/settings");
    screen.getByText("rules page");
    expect(screen.getByTestId("where").textContent).toBe("/rules");
  });
});
