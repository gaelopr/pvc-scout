import { defineConfig, devices } from "@playwright/test";

const WEB_PORT = 3100;
const API_PORT = 8000;
const baseURL = `http://127.0.0.1:${WEB_PORT}`;

// The webServer entries are spawned by Node, so they resolve `python` from the
// system PATH; the Windows launcher picks the interpreter that has uvicorn.
const API_COMMAND =
  process.platform === "win32"
    ? "py -3 -m uvicorn api.main:app"
    : "python -m uvicorn api.main:app";

/**
 * Browser suite for the flows repaired in the end-to-end audit. It runs against
 * the real Next.js app and the real FastAPI service, so the numbers on screen are
 * computed live. `npm run test:e2e` from `web/` starts both servers if they are
 * not already up.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 25_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    viewport: { width: 1280, height: 900 },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `${API_COMMAND} --host 127.0.0.1 --port ${API_PORT}`,
      cwd: "..",
      env: { PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
      url: `http://127.0.0.1:${API_PORT}/health`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: `npx next dev --hostname 127.0.0.1 --port ${WEB_PORT}`,
      cwd: ".",
      url: baseURL,
      reuseExistingServer: true,
      timeout: 240_000,
    },
  ],
});
