// The built dashboard (frontend/dist) in Chromium, as nginx serves it: with the Content-Security-Policy of
// docker/security-headers.conf, and with the API unreachable, so it runs on the demo data. Every page and the flag's
// panel are checked with axe-core (WCAG 2.0/2.1 A and AA): a `serious` or `critical` problem fails, the rest is printed;
// so does anything the policy blocks and any script or console error.
// Run: npm run build -w frontend && npm run test:browser -w frontend (Chromium from `npx playwright install chromium`;
// CHROMIUM_PATH picks another binary).

import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync, createReadStream } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const DIST = join(ROOT, "frontend", "dist");
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const FAILING = new Set(["serious", "critical"]);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ico": "image/x-icon" };

/** The headers nginx adds to the dashboard, read from docker/security-headers.conf (add_header "Name" "value"). */
function securityHeaders() {
  const conf = readFileSync(join(ROOT, "docker", "security-headers.conf"), "utf8");
  return Object.fromEntries([...conf.matchAll(/^add_header\s+(\S+)\s+"([^"]*)"/gm)].map((m) => [m[1], m[2]]));
}

let server;
let base;
let browser;

before(async () => {
  assert.ok(existsSync(join(DIST, "index.html")), "build the dashboard first: npm run build -w frontend");
  const headers = securityHeaders();
  assert.match(headers["Content-Security-Policy"] ?? "", /script-src 'self'/, "the policy is read from docker/security-headers.conf");
  server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    // The API is down: the dashboard falls back to the demo data (502/503/504, frontend/src/api/client.ts).
    if (path.startsWith("/api/")) return res.writeHead(503).end();
    if (path === "/__axe.js") return res.writeHead(200, { ...headers, "content-type": "text/javascript" }).end(AXE);
    let file = normalize(join(DIST, path));
    if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, "index.html");
    res.writeHead(200, { ...headers, "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});

after(async () => {
  await browser?.close();
  server?.close();
});

/** A page that records script and console errors and policy violations from before its first script runs. */
async function openPage(viewport = { width: 1440, height: 900 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // The demo starts with the API answering 503: the browser reports each of those as a failed resource.
  page.on("console", (m) => m.type() === "error" && !/status of 503/.test(m.text()) && errors.push(m.text()));
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  return { page, errors };
}

/** Fails on blocked resources, errors, and serious or critical axe problems; prints the others. */
async function check(t, { page, errors }, label) {
  const csp = await page.evaluate(() => window.__csp.slice());
  const pageErrors = errors.splice(0);
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ url: `${base}/__axe.js` });
  const found = await page.evaluate(
    async (tags) =>
      (await window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] })).violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
      })),
    TAGS,
  );
  const describe = (v) => `${v.impact} ${v.id}: ${v.help} — ${v.targets.join(" | ")}`;
  const minor = found.filter((v) => !FAILING.has(v.impact));
  if (minor.length) t.diagnostic(`${label}: ${minor.map(describe).join("; ")}`);
  assert.deepEqual(csp, [], `${label}: blocked by the Content-Security-Policy`);
  assert.deepEqual(pageErrors, [], `${label}: script or console errors`);
  assert.deepEqual(found.filter((v) => FAILING.has(v.impact)).map(describe), [], `${label}: serious or critical accessibility problems`);
}

/** Waits until the open dialog has finished animating in (framer-motion): opaque and no longer moving. */
async function dialogSettled(page) {
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[role="dialog"]');
      if (!el || getComputedStyle(el).opacity !== "1") return false;
      const x = el.getBoundingClientRect().x;
      const last = window.__dialogX;
      window.__dialogX = x;
      return last === x;
    },
    undefined,
    { polling: 100 },
  );
}

async function openDemo(page) {
  await page.goto(`${base}/`);
  await page.getByRole("button", { name: "Open the demo" }).click();
  await page.getByRole("heading", { name: "Flags", level: 1 }).waitFor();
}

test("the sign-in page, every page of the menu and the flag's panel pass axe under the policy", async (t) => {
  const tab = await openPage();
  const { page } = tab;
  await page.goto(`${base}/`);
  await page.getByRole("button", { name: "Open the demo" }).waitFor();
  await check(t, tab, "sign-in page (API unreachable)");

  await page.getByRole("button", { name: "Open the demo" }).click();
  await page.getByRole("heading", { name: "Flags", level: 1 }).waitFor();
  await page.getByRole("region", { name: "Needs attention" }).waitFor();
  await check(t, tab, "Flags");

  await page.getByRole("button", { name: "By service" }).click();
  await check(t, tab, "Flags by service");
  await page.getByRole("button", { name: "By flag" }).click();

  await page.getByRole("button", { name: "Open flag" }).click();
  await dialogSettled(page);
  await check(t, tab, "a flag's panel");
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "New flag" }).click();
  await page.getByRole("dialog", { name: "Create flag" }).waitFor();
  await dialogSettled(page);
  await check(t, tab, "New flag dialog");
  await page.getByRole("button", { name: "Close" }).click();

  for (const [label, href] of [
    ["Services", "/services"],
    ["Rules", "/rules"],
    ["Audit log", "/audit-log"],
    ["Notifications", "/notifications"],
  ]) {
    await page.locator(`nav a[href="${href}"]`).click();
    await page.getByRole("heading", { name: label, level: 1 }).waitFor();
    await check(t, tab, label);
  }
  await page.close();
});

test("on a phone the flag table scrolls inside its card and the page passes axe", async (t) => {
  const tab = await openPage({ width: 390, height: 844 });
  await openDemo(tab.page);
  const box = await tab.page.locator("table").evaluate((table) => {
    const wrap = table.parentElement;
    return { overflow: getComputedStyle(wrap).overflowX, scrolls: wrap.scrollWidth > wrap.clientWidth, page: document.documentElement.scrollWidth };
  });
  assert.equal(box.overflow, "auto");
  assert.ok(box.scrolls, "the table is wider than the phone and scrolls");
  assert.ok(box.page <= 390, `the page itself does not scroll sideways (${box.page}px)`);
  await check(t, tab, "Flags on a phone");
  await tab.page.close();
});

test("a person signed in to two organizations gets the organization switcher, and the page passes axe", async (t) => {
  const tab = await openPage();
  const { page } = tab;
  // Signed in (GET /api/me), the rest of the API still down: the shell shows the person and their organizations.
  const user = {
    username: "a.kowalska",
    name: "Anna Kowalska",
    role: "admin",
    organization: "acme",
    organizations: [
      { organization: "acme", role: "admin" },
      { organization: "di", role: "viewer" },
    ],
  };
  await page.route("**/api/me", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user) }));
  await page.goto(`${base}/`);
  await page.getByRole("heading", { name: "Flags", level: 1 }).waitFor();
  const select = page.getByRole("combobox", { name: "Organization" });
  await select.waitFor();
  assert.equal(await select.inputValue(), "acme");
  assert.deepEqual(await select.locator("option").allTextContents(), ["acme — Admin", "di — Viewer"]);
  await check(t, tab, "Flags with the organization switcher");
  await page.close();
});
