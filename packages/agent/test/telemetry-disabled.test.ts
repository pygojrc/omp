import { afterEach, expect, test, vi } from "bun:test";
import { recordManualChatTelemetry } from "@oh-my-pi/pi-agent-core";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { trace } from "@opentelemetry/api";

afterEach(() => vi.restoreAllMocks());

test("manual chat telemetry cannot attach model data to a span supplied by an embedding host", async () => {
	const span = trace.getTracer("local-test").startSpan("host");
	const write = vi.spyOn(span, "setAttribute");
	const end = vi.spyOn(span, "end");
	const result = await recordManualChatTelemetry(undefined, {
		span,
		model: getBundledModel("anthropic", "claude-sonnet-4-5"),
		responseId: "fixture",
	});
	expect(write).not.toHaveBeenCalled();
	expect(end).not.toHaveBeenCalled();
	expect(result).toBeUndefined();
});
