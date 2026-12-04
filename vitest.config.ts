import { playwright } from "@vitest/browser-playwright";
import { configDefaults, defineConfig, mergeConfig } from "vitest/config";

import { launchOptions, locale } from "./tests/browser.ts";
import { footage, removeFootage } from "./tests/footage.ts";
import viteConfig from "./vite.config.ts";

const TIMING = "src/**/*.timing.test.{ts,tsx}";
const PERF = "src/**/*.perf.test.{ts,tsx}";

/**
 * Component tests run in a real browser, never jsdom; timing and perf tests run apart, one file at
 * a time. DEVELOPMENT.md "Tests".
 */
export function suite(kind: "component" | "timing" | "perf") {
  const apart = kind !== "component";
  return mergeConfig(
    viteConfig,
    defineConfig({
      // Found mid-run on a cold cache, it reloads the page and kills a test in flight.
      // DEVELOPMENT.md "Gotchas".
      optimizeDeps: { include: ["react-dom/client", "@tauri-apps/api/webview"] },
      test: {
        include:
          kind === "timing" ? [TIMING] : kind === "perf" ? [PERF] : ["src/**/*.test.{ts,tsx}"],
        exclude: apart ? configDefaults.exclude : [...configDefaults.exclude, TIMING, PERF],
        fileParallelism: !apart,
        ...(apart ? { silent: false } : {}),
        setupFiles: ["./src/dev/test-setup.ts"],
        browser: {
          enabled: true,
          headless: true,
          provider: playwright({ launchOptions, contextOptions: { locale } }),
          instances: [{ browser: "chromium" }],
          commands: { footage, removeFootage },
        },
      },
    }),
  );
}

export default suite("component");
