import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-04",
		compatibilityDate: "2026-12-26",
		entrypoint,
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			NOTES: bindings.kv({
				id: "4b55e3c1b9454924815321534390c411",
			}),
			DB: bindings.d1({
				id: "338a5cc4-0015-4c3c-9366-0dbd2401648d",
			}),
		},
	},
});
