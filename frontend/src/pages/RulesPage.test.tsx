import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RULES } from "../lib/rulesCatalog";
import { useStore } from "../state/useStore";
import type { Role } from "../types";
import { RulesPage } from "./RulesPage";

vi.mock("../state/useStore", () => ({ useStore: vi.fn() }));

const setStaleThreshold = vi.fn();

function renderAs(role: Role) {
  vi.mocked(useStore).mockReturnValue({ role, staleThresholdDays: 30, setStaleThreshold } as unknown as ReturnType<typeof useStore>);
  render(<RulesPage />);
}

afterEach(cleanup);

describe("RulesPage", () => {
  it("RULES-02: lists every enforced rule with what it does, in the order of rules.ts", () => {
    renderAs("viewer");
    screen.getByRole("heading", { name: "Rules", level: 1 });
    const list = screen.getByRole("region", { name: "What is enforced" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((i) => within(i).getByRole("heading", { level: 3 }).textContent)).toEqual(RULES.map((r) => r.title));
    within(items[1]!).getByText("refuses the change");
    within(items[5]!).getByText(/after 5 minutes/);
  });

  it("RULES-03: only an Admin changes the removal threshold, and the store's answer is shown", async () => {
    renderAs("editor");
    const days = screen.getByRole("spinbutton", { name: "Stale threshold in days" });
    expect((days as HTMLInputElement).disabled).toBe(true);
    screen.getByText("Only Admins can change it.");
    cleanup();

    renderAs("admin");
    setStaleThreshold.mockResolvedValue({ ok: false, reason: "Enter a whole number of days from 1 to 365." });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Stale threshold in days" }), { target: { value: "45" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(setStaleThreshold).toHaveBeenCalledWith(45);
    screen.getByText("Not saved: Enter a whole number of days from 1 to 365.");
  });
});
