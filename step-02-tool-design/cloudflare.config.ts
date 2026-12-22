import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-02",
		compatibilityDate: "2026-12-22",
		entrypoint,
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			// This step's own notes store, so step 2 shares no data with any
			// other step's Worker ("Copying a step" in AGENTS.md).
			NOTES: bindings.kv({
				id: "78e5388bba5349f7b40355032cf9947e",
			}),
		},
	},
});
