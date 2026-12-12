import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStore } from "../../state/useStore";
import { daysBefore, makeBinding, makeFlag, makeService, NOW } from "../../test/factories";
import { FlagTable } from "./FlagTable";
import { AttentionBanner } from "./AttentionBanner";

vi.mock("../../state/useStore", () => ({ useStore: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const services = [{ ...makeService("svc-api", "orders-api"), checkIns: { prod: daysBefore(3) } }, makeService("svc-web", "shop-web")];
const flags = [
  makeFlag({
    key: "checkout",
    description: "New checkout",
    owner: "Anna",
    on: ["test", "qa", "prod"],
    services: [makeBinding("svc-api"), makeBinding("svc-web")],
  }),
  makeFlag({ key: "co2Report", type: "feature" }),
];

describe("FlagTable", () => {
  beforeEach(() => vi.mocked(useStore).mockReturnValue({ flags, services, staleThresholdDays: 30 } as unknown as ReturnType<typeof useStore>));

  it("TABLE-01: has the canvas's columns, with state per environment named for screen readers and the owner", () => {
    render(<FlagTable flags={flags} onSelect={vi.fn()} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Flag", "Type", "Test", "QA", "Prod", "Lifecycle", "Owner"]);
    const [, checkout, co2] = screen.getAllByRole("row");
    within(checkout).getByText("New checkout · orders-api, shop-web");
    within(checkout).getByRole("img", { name: "On in Prod" });
    within(checkout).getByText("Anna");
    within(checkout).getByText("Drift · 1 service");
    within(co2).getByRole("img", { name: "Off in QA" });
    within(co2).getByText("—");
  });

  it("TABLE-02: the flag's key is a button, so the row opens from the keyboard too", () => {
    const onSelect = vi.fn();
    render(<FlagTable flags={flags} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: "co2Report" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("co2Report");
  });

  it("TABLE-03: says so when no flag matches", () => {
    render(<FlagTable flags={[]} onSelect={vi.fn()} />);
    screen.getByText("No flags match your filters.");
  });
});

describe("AttentionBanner", () => {
  it("BANNER-01: shows the most urgent flag with its reason and opens it", () => {
    vi.mocked(useStore).mockReturnValue({ flags, services, staleThresholdDays: 30 } as unknown as ReturnType<typeof useStore>);
    const onOpen = vi.fn();
    render(<AttentionBanner onOpen={onOpen} />);
    const banner = screen.getByRole("region", { name: "Needs attention" });
    expect(banner.className).toContain("dis-banner--problem");
    within(banner).getByText(/orders-api has not read prod/);
    fireEvent.click(within(banner).getByRole("button", { name: "Open flag" }));
    expect(onOpen).toHaveBeenCalledWith("checkout");
  });

  it("BANNER-02: is not there when nothing needs attention", () => {
    vi.mocked(useStore).mockReturnValue({ flags: [flags[1]], services, staleThresholdDays: 30 } as unknown as ReturnType<typeof useStore>);
    const { container } = render(<AttentionBanner onOpen={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });
});
