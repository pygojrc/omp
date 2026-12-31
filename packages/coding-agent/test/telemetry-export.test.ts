import { expect, test } from "bun:test";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { createAgentSession } from "@oh-my-pi/pi-coding-agent/sdk";
import { TempDir } from "@oh-my-pi/pi-utils";
import { createInMemoryAuthStorage } from "./helpers/agent-session-setup";
import { withEnv } from "./helpers/Ucodingagen4";

test("a legacy OTLP opt-in does not export SDK session data on dispose", async () => {
	let requests = 0;
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch() {
			requests++;
			return new Response();
		},
	});
	using dir = TempDir.createSync("omp-private-sdk-");
	const authStorage = createInMemoryAuthStorage();
	try {
		await withEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: server.url.href, OTEL_SDK_DISABLED: "false" }, async () => {
			const { session } = await createAgentSession({
				agentDir: dir.path(),
				authStorage,
				settings: Settings.isolated({ "telemetry.otlpExportEnabled": true }),
				model: getBundledModel("openai", "gpt-4o-mini"),
				telemetry: { captureMessageContent: "full" },
				contextFiles: [],
				enableMCP: false,
				skipPythonPreflight: true,
			});
			try {
				expect(session.agent.telemetry).toBeUndefined();
			} finally {
				await session.dispose();
			}
			expect(requests).toBe(0);
		});
	} finally {
		authStorage.close();
		await server.stop(true);
	}
});
