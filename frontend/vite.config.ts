/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig, type Plugin } from "vite";
import { scopeSuiteTokens } from "./src/lib/suiteTokens.ts";

/** The pinned suite tokens scoped to the app switcher's popover, before the CSS pipeline (src/lib/suiteTokens.ts); never a ?url or ?raw import of the file. */
const suiteTokens: Plugin = {
  name: "suite-tokens-scope",
  enforce: "pre",
  transform(code, id) {
    return id.endsWith("/src/design/tokens.css") ? { code: scopeSuiteTokens(code), map: null } : undefined;
  },
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), suiteTokens],
  // @shipscope/shared is used from its TypeScript sources here, so a rule change shows up without building it first.
  resolve: { conditions: ["source", ...defaultClientConditions] },
  server: {
    // during development, forward /api/* to the NestJS backend (npm run start:dev in the repo root)
    proxy: { "/api": "http://localhost:3000" },
  },
  test: {
    // *.test.ts(x), not *.spec.ts: the backend's Vitest collects **/*.spec.ts across the whole repository.
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    clearMocks: true,
    restoreMocks: true,
    unstubGlobals: true,
  },
});
