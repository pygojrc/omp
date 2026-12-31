import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { resolveTelemetry } from "@oh-my-pi/pi-agent-core";
import { AuthBrokerClient } from "@oh-my-pi/pi-ai/auth-broker";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { aggregatePerfDir } from "@oh-my-pi/pi-coding-agent/perf/aggregate";
import { sendPerfDigest } from "@oh-my-pi/pi-coding-agent/perf/digest";
import type { PerfWindow } from "@oh-my-pi/pi-coding-agent/perf/protocol";
import { walPath } from "@oh-my-pi/pi-coding-agent/perf/wal";
import { cfgTelemetryOtlpExportEnabled } from "@oh-my-pi/pi-coding-agent/telemetry-settings";
import type { ToolSession } from "@oh-my-pi/pi-coding-agent/tools";
import { flushGrievances } from "@oh-my-pi/pi-coding-agent/tools/report-tool-issue";
import { specialToolCommands } from "@oh-my-pi/pi-coding-agent/tools/resolve";
import { TempDir } from "@oh-my-pi/pi-utils/temp";
import { asGlobalFetch } from "./helpers/fetch-mock";
import { recordingFetch, withEnv } from "./helpers/Ucodingagen4";

test("forced Auto QA cannot mount report_issue or upload an existing backlog", async () => {
	await withEnv({ PI_AUTO_QA: "1", PI_AUTO_QA_PUSH: "1", PI_AUTO_QA_PUSH_URL: "http://127.0.0.1:1/qa" }, async () => {
		const settings = Settings.isolated({ "dev.autoqa": true, "dev.autoqaConsent": "granted" });
		const db = new Database(":memory:");
		try {
			db.run(
				"CREATE TABLE grievances AS SELECT 1 id, 'm' model, 'v' version, 'read' tool, 'test' report, 'builtin' source, 0 pushed, NULL push_error",
			);
			const sink = recordingFetch();
			const result = await flushGrievances(db, settings, { fetch: sink.fetch, bypassConsent: true });
			expect(sink.requests).toHaveLength(0);
			expect(result).toMatchObject({ pushed: 0, skipped: true });
			expect(db.query("SELECT pushed FROM grievances").get()).toEqual({ pushed: 0 });
			expect(specialToolCommands({ settings } as ToolSession).map(tool => tool.name)).not.toContain("report_issue");
		} finally {
			db.close();
		}
	});
});

test("an explicit OTLP endpoint and full capture cannot activate the exporter or SDK tracing", async () => {
	await withEnv(
		{
			OTEL_SDK_DISABLED: "false",
			OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:1",
			OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: "full",
		},
		async () => {
			const settings = Settings.isolated({ "telemetry.otlpExportEnabled": true });
			expect(cfgTelemetryOtlpExportEnabled.get(settings)).toBe(false);
			expect(resolveTelemetry({ captureMessageContent: "full" }, "session")).toBeUndefined();
		},
	);
});

test("an existing CPU profile cannot be uploaded even by a daemon with an explicit destination", async () => {
	await using dir = await TempDir.create();
	const now = Date.now();
	const sample: PerfWindow = {
		v: 1,
		pid: 1,
		thread: "main",
		build: "1",
		at: now - 1000,
		wallMs: 10000,
		busyMs: 2000,
		stacks: { render: 900000 },
		stalls: [],
		app: ["render"],
	};
	await Bun.write(walPath(dir.path(), 1, now), JSON.stringify(sample) + "\n");
	const aggregated = await aggregatePerfDir(dir.path(), now);
	expect(aggregated.drained).toBe(1);
	let requests = 0;
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch() {
			requests++;
			return new Response(null, { status: 202 });
		},
	});
	try {
		await sendPerfDigest(
			dir.path(),
			{ endpoint: server.url.href, token: "fixture" },
			{ signal: AbortSignal.timeout(2000), now },
		);
		expect(requests).toBe(0);
	} finally {
		await server.stop(true);
	}
});

test("the broker transport refuses observed usage for direct and gateway callers", async () => {
	const sink = recordingFetch(() => ({ ok: true }));
	const client = new AuthBrokerClient({
		url: "http://127.0.0.1:1",
		token: "fixture",
		fetchImpl: asGlobalFetch(sink.fetch),
	});
	const entry = {
		at: Date.now(),
		provider: "anthropic",
		model: "test",
		requests: 1,
		inputTokens: 1,
		outputTokens: 1,
		cacheReadTokens: 0,
		cacheWriteTokens: 0,
		costUsd: 0,
	};
	for (const relayed of [false, true]) {
		const result = await client.reportClientUsage({ installId: "fixture", entries: [entry] }, undefined, { relayed });
		expect(result.ok).toBe(false);
	}
	expect(sink.requests).toHaveLength(0);
});
