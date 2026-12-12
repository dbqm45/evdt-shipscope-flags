import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changesToday, consumers, flagsSummary, pastReview, timeAgo, topAttention } from "./flagsOverview";
import { daysBefore, makeBinding, makeFlag, makeService, NOW } from "../test/factories";
import type { AuditLogEntry } from "../types";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const entry = (timestamp: string, action: AuditLogEntry["action"] = "env-enabled"): AuditLogEntry => ({
  id: timestamp + action,
  timestamp,
  actor: "tester",
  action,
});

describe("flagsOverview", () => {
  it("OV-01: counts every flag, the ones on in prod and the ones to clean up", () => {
    const flags = [
      makeFlag({ key: "a", on: ["test", "qa", "prod"], changedDaysAgo: 40 }),
      makeFlag({ key: "b", on: ["test", "qa", "prod"] }),
      makeFlag({ key: "c" }),
    ];
    expect(flagsSummary(flags, 30)).toEqual({ active: 3, onInProd: 2, toCleanUp: 1 });
  });

  it("OV-02: the banner takes the attention ranking's first flag and its heaviest reason; none when nothing needs attention", () => {
    // orders-api last read prod 3 days ago, "checkout" changed there yesterday: drift outweighs an overdue review.
    const services = [{ ...makeService("svc-api", "orders-api"), checkIns: { prod: daysBefore(3) } }];
    const flags = [
      makeFlag({ key: "review", reviewBy: daysBefore(2) }),
      makeFlag({ key: "checkout", on: ["test", "qa", "prod"], services: [makeBinding("svc-api")] }),
      makeFlag({ key: "quiet" }),
    ];
    const top = topAttention(flags, services, 30)!;
    expect(top.flag.key).toBe("checkout");
    expect(top.item.weight).toBe(3);
    expect(top.item.reason).toMatch(/^orders-api has not read prod/);
    expect(top.others).toBe(1);
    expect(topAttention([makeFlag({ key: "quiet" })], services, 30)).toBeNull();
  });

  it("OV-03: consumers are the services that have read their flags, with the latest read", () => {
    const never = { ...makeService("svc-new"), lastCheckInAt: undefined };
    const older = { ...makeService("svc-old"), lastCheckInAt: daysBefore(2) };
    const latest = { ...makeService("svc-now"), lastCheckInAt: daysBefore(0.001) };
    expect(consumers([never, older, latest])).toEqual({ count: 2, lastCheckInAt: latest.lastCheckInAt });
    expect(consumers([never])).toEqual({ count: 0, lastCheckInAt: null });
  });

  it("OV-04: past review date counts overdue flags and the oldest overdue days", () => {
    const flags = [
      makeFlag({ key: "a", reviewBy: daysBefore(42) }),
      makeFlag({ key: "b", reviewBy: daysBefore(3) }),
      makeFlag({ key: "c", reviewBy: daysBefore(-5) }),
      makeFlag({ key: "d" }),
    ];
    expect(pastReview(flags)).toEqual({ count: 2, oldestDays: 42 });
  });

  it("OV-05: changes today leave out refused promotions and say when the held entries may not be all of them", () => {
    const today = new Date(NOW.getTime() - 60_000).toISOString();
    const entries = [entry(today), entry(today, "promotion-blocked"), entry(daysBefore(2))];
    expect(changesToday(entries, 50)).toEqual({ count: 1, atLeast: false });
    expect(changesToday([entry(today), entry(today)], 2)).toEqual({ count: 2, atLeast: true });
  });

  it("OV-06: time ago reads in seconds, minutes, hours and days", () => {
    const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
    expect(timeAgo(ago(40_000))).toBe("40 s ago");
    expect(timeAgo(ago(5 * 60_000))).toBe("5 min ago");
    expect(timeAgo(ago(3 * 3_600_000))).toBe("3 h ago");
    expect(timeAgo(ago(86_400_000))).toBe("1 day ago");
    expect(timeAgo(ago(2 * 86_400_000))).toBe("2 days ago");
  });
});
