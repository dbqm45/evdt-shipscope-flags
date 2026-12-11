import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api/client";
import { SuiteSwitcher } from "./SuiteSwitcher";

vi.mock("../../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/client")>();
  return { ...actual, api: { ...actual.api, suiteApps: vi.fn() } };
});

afterEach(cleanup);

const LIST = {
  organization: "acme",
  current: "di-release-control",
  apps: [
    { app: "di-admin", name: "Admin Console", url: "https://id.example.com/admin", access: true },
    { app: "di-release-control", name: "DI Release Control", url: "https://release-control.example.com", access: true },
    { app: "di-release", name: "DI Release", url: "https://release.example.com", access: false },
  ],
};

describe("SuiteSwitcher", () => {
  it("SW-08: shows the person's applications: a link per app with a page, the current one marked, the rest locked", async () => {
    vi.mocked(api.suiteApps).mockResolvedValue(LIST);
    const { container } = render(<SuiteSwitcher enabled />);
    const button = await screen.findByLabelText("DI Suite applications");
    fireEvent.click(button);
    expect(screen.getByRole("link", { name: "Admin Console" }).getAttribute("href")).toBe("https://id.example.com/admin");
    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe("DI Release Control");
    expect(container.querySelector(".is-locked")?.textContent).toBe("DI ReleaseNo access");
    expect(screen.getByText("acme")).toBeTruthy();
  });

  it("SW-09: closes on Escape", async () => {
    vi.mocked(api.suiteApps).mockResolvedValue(LIST);
    const { container } = render(<SuiteSwitcher enabled />);
    fireEvent.click(await screen.findByLabelText("DI Suite applications"));
    const details = container.querySelector("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    await waitFor(() => expect(details.open).toBe(true));
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(details.open).toBe(false));
  });

  it("SW-10: shows nothing without a list, on a failure, or when not asked to (demo mode, break-glass)", async () => {
    vi.mocked(api.suiteApps).mockResolvedValue({ apps: null });
    const first = render(<SuiteSwitcher enabled />);
    await waitFor(() => expect(api.suiteApps).toHaveBeenCalledTimes(1));
    expect(first.container.innerHTML).toBe("");
    first.unmount();
    vi.mocked(api.suiteApps).mockRejectedValue(new Error("down"));
    const second = render(<SuiteSwitcher enabled />);
    await waitFor(() => expect(api.suiteApps).toHaveBeenCalledTimes(2));
    expect(second.container.innerHTML).toBe("");
    second.unmount();
    render(<SuiteSwitcher enabled={false} />);
    expect(api.suiteApps).toHaveBeenCalledTimes(2);
  });
});
