import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { useStore } from "../state/useStore";
import { makeFlag } from "../test/factories";
import type { Role } from "../types";
import { NotificationsPage } from "./NotificationsPage";

vi.mock("../state/useStore", () => ({ useStore: vi.fn() }));
vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, api: { getNotifications: vi.fn(), saveNotifications: vi.fn(), testNotification: vi.fn() } };
});

const FLAGS = [makeFlag({ key: "checkout-v2", notify: true }), makeFlag({ key: "quiet" }), makeFlag({ key: "new-pricing", notify: true })];

async function renderAs(role: Role, { demo = false, enabled = false } = {}) {
  vi.mocked(api.getNotifications).mockResolvedValue({ enabled, webhookUrl: "https://hooks.slack.com/…/abcd" });
  vi.mocked(useStore).mockReturnValue({ role, demo, flags: FLAGS } as unknown as ReturnType<typeof useStore>);
  await act(async () => {
    render(
      <MemoryRouter>
        <NotificationsPage />
      </MemoryRouter>,
    );
  });
}

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

describe("NotificationsPage", () => {
  it("NOTIFY-01: shows the stored setting, and lists the flags notified on their own as links to their panel", async () => {
    await renderAs("admin");
    screen.getByRole("heading", { name: "Notifications", level: 1 });
    expect((screen.getByRole("switch", { name: "Production change notifications" }) as HTMLElement).getAttribute("aria-checked")).toBe("false");
    const own = screen.getByRole("region", { name: "Flags notified on their own" });
    within(own).getByText(/Only these flags are notified about now/);
    expect(
      within(own)
        .getAllByRole("link")
        .map((l) => [l.textContent, l.getAttribute("href")]),
    ).toEqual([
      ["checkout-v2", "/?flag=checkout-v2"],
      ["new-pricing", "/?flag=new-pricing"],
    ]);
    screen.getByText(/break-glass sign-in alerts/);
  });

  it("NOTIFY-02: an Editor sees the settings but cannot change or test them", async () => {
    await renderAs("editor", { enabled: true });
    expect((screen.getByRole("switch", { name: "Production change notifications" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Send test message" }) as HTMLButtonElement).disabled).toBe(true);
    screen.getByText("Only Admins can change notifications.");
    within(screen.getByRole("region", { name: "Flags notified on their own" })).getByText(/Every flag is notified about now/);
  });

  it("NOTIFY-03: a refused save restores the switch and shows the server's reason", async () => {
    await renderAs("admin");
    vi.mocked(api.saveNotifications).mockRejectedValue(new Error("The webhook host is not allowed."));
    await act(async () => void fireEvent.click(screen.getByRole("switch", { name: "Production change notifications" })));
    expect(api.saveNotifications).toHaveBeenCalledWith({ enabled: true, webhookUrl: "https://hooks.slack.com/…/abcd" });
    expect(screen.getByRole("switch", { name: "Production change notifications" }).getAttribute("aria-checked")).toBe("false");
    screen.getByText(/^Not saved:/);
  });

  it("NOTIFY-04: in demo mode nothing is asked from the API and a test message cannot be sent", async () => {
    await renderAs("admin", { demo: true });
    expect(api.getNotifications).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Send test message" }) as HTMLButtonElement).disabled).toBe(true);
    within(screen.getByRole("region", { name: "Flags notified on their own" })).getAllByRole("link");
  });
});
