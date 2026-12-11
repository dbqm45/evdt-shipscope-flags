/**
 * The pinned suite tokens (src/design/tokens.css) scoped to the app switcher's popover: `:root` → `.dis-switcher`,
 * because some of their names (--font-sans, --font-mono) are also this app's own Tailwind theme variables and the
 * dashboard keeps its look. Run at build time by the Vite plugin in vite.config.ts, so the menu's look is part of the
 * bundled stylesheet: the dashboard's Content-Security-Policy (style-src 'self') allows no <style> added at run time.
 */
export function scopeSuiteTokens(tokens: string): string {
  if (tokens.split(":root {").length !== 2) throw new Error("the design copy has exactly one :root block in tokens.css");
  return tokens.replace(":root {", ".dis-switcher {");
}
