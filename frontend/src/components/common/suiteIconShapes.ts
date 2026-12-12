// The suite's icons the dashboard draws, as the pinned copy has them (src/design/icons/<name>.svg, scripts/sync-design.mjs):
// the same shapes under the suite's fixed root (24 × 24, stroke 2, round caps). StatusPill.test.tsx compares them.

type Shape = ["path", { d: string }] | ["circle", { cx: string; cy: string; r: string }];

export type SuiteIconName = "ok" | "progress" | "waiting" | "problem" | "neutral" | "menu" | "grid";

const GRID = ["5", "12", "19"].flatMap((cy) => ["5", "12", "19"].map((cx): Shape => ["circle", { cx, cy, r: "1.6" }]));

export const SUITE_ICONS: Record<SuiteIconName, Shape[]> = {
  ok: [["path", { d: "m5 12.5 4.5 4.5L19 7.5" }]],
  progress: [["path", { d: "M21 12a9 9 0 1 1-3-6.7" }]],
  waiting: [
    ["circle", { cx: "12", cy: "12", r: "8.5" }],
    ["path", { d: "M12 7.5V12l3 2" }],
  ],
  problem: [
    ["path", { d: "M12 3.5 2.5 20h19z" }],
    ["path", { d: "M12 10v4.5M12 17.5h.01" }],
  ],
  neutral: [["path", { d: "M6 12h12" }]],
  menu: [["path", { d: "M4 7h16M4 12h16M4 17h16" }]],
  grid: GRID,
};
