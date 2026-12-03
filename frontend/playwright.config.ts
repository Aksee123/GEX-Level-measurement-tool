/**
 * End-to-end tests (reviewer owned). Starts the real FastAPI backend and the
 * Vite dev server, then drives Chromium.
 *
 *   cd frontend
 *   npx playwright install chromium      # once per machine
 *   npm run e2e
 *
 * Needs backend/.venv with the backend installed (scripts/dev.sh or dev.ps1 creates it).
 * Set PW_CHROMIUM_PATH to use an already installed Chrome instead of the downloaded one.
 */
import { defineConfig, devices } from "@playwright/test";

const isWin = process.platform === "win32";
const python = isWin ? "..\\backend\\.venv\\Scripts\\python.exe" : "../backend/.venv/bin/python";
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e/.results",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { outputFolder: "e2e/.report", open: "never" }]],
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, launchOptions: { executablePath } },
    },
  ],
  webServer: [
    {
      command: `${python} -m uvicorn app.main:app --host 127.0.0.1 --port 8000`,
      cwd: "../backend",
      url: "http://127.0.0.1:8000/api/health",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: "npm run dev -- --port 5173 --strictPort",
      url: "http://localhost:5173",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
