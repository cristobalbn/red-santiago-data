import { defineConfig } from "@playwright/test";

import { appPort, appUrl, awsUrl, testEnv } from "./e2e/environment";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/setup.ts",
  forbidOnly: Boolean(process.env.CI),
  workers: 2,
  expect: { timeout: 10_000 },
  use: {
    baseURL: appUrl,
    browserName: "chromium",
    viewport: { width: 1440, height: 900 },
    colorScheme: "light",
    trace: "retain-on-failure",
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  webServer: [
    {
      command: "npx tsx e2e/aws-fixtures.ts",
      url: `${awsUrl}/health`,
      env: testEnv,
    },
    {
      command: `npm run start -- --hostname localhost --port ${appPort}`,
      url: `${appUrl}/api/health`,
      env: testEnv,
    },
  ],
});
