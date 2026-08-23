import { defineConfig } from "@playwright/test";

const port = process.env.PLAYWRIGHT_PORT ?? "3000";
const baseUrl = `http://127.0.0.1:${port}`;

export default defineConfig( {
	testDir: "./tests/e2e",
	fullyParallel: true,
	forbidOnly: Boolean( process.env.CI ),
	retries: process.env.CI ? 2 : 0,
	reporter: "html",
	use: {
		baseURL: baseUrl,
		trace: "on-first-retry",
	},
	projects: [
		{
			name: "mobile-chromium",
			use: { browserName: "chromium", viewport: { width: 390, height: 844 } },
		},
		{
			name: "tablet-chromium",
			use: { browserName: "chromium", viewport: { width: 820, height: 1180 } },
		},
		{
			name: "desktop-chromium",
			use: { browserName: "chromium", viewport: { width: 1440, height: 900 } },
		},
	],
	webServer: {
		command: `pnpm build && pnpm start --port ${port}`,
		url: baseUrl,
		reuseExistingServer: !process.env.CI,
		timeout: 180_000,
	},
} );
