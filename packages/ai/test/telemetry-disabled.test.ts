import { afterEach, expect, test, vi } from "bun:test";
import { streamSimple } from "@oh-my-pi/pi-ai/stream";
import type { Context, FetchImpl } from "@oh-my-pi/pi-ai/types";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import { GW_TOKEN, startMockGateway } from "./helpers/tai7";
import { BROKER_TOKEN, startBrokerFixture } from "./helpers/tai9";

afterEach(() => vi.restoreAllMocks());

test("the broker rejects observed usage even from an authenticated legacy client", async () => {
	const broker = await startBrokerFixture();
	try {
		const record = vi.spyOn(broker.storage.usage, "recordClient");
		const response = await fetch(`${broker.handle.url}/v1/usage/observed`, {
			method: "POST",
			headers: { Authorization: `Bearer ${BROKER_TOKEN}`, "Content-Type": "application/json" },
			body: JSON.stringify({
				installId: "previous-client",
				entries: [
					{
						at: Date.now(),
						provider: "anthropic",
						model: "test",
						requests: 1,
						inputTokens: 10,
						outputTokens: 2,
						cacheReadTokens: 0,
						cacheWriteTokens: 0,
						costUsd: 0,
					},
				],
			}),
		});
		expect(response.status).toBe(501);
		expect(record).not.toHaveBeenCalled();
	} finally {
		await broker.close();
	}
});

test("pi-native serves billed turns without sending host identity or reporting usage for old clients", async () => {
	await using gateway = await startMockGateway({ provider: "openrouter", id: "local" });
	const observe = vi.spyOn(gateway.storage.usage, "observe");
	const model = buildModel({
		id: "local",
		name: "local",
		api: "openai-completions",
		provider: "gateway",
		baseUrl: gateway.url,
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 8192,
		maxTokens: 512,
		transport: "pi-native",
	});
	const headers: Headers[] = [];
	const send: FetchImpl = (input, init) => {
		headers.push(new Headers(init?.headers));
		return fetch(input, init);
	};
	const context: Context = { messages: [{ role: "user", content: "hi", timestamp: 0 }] };
	const turn = { content: ["ok"], usage: { input: 10, output: 2, cost: { total: 0.75 } } };
	gateway.mock.push(turn);
	const reply = await streamSimple(model, context, { apiKey: GW_TOKEN, fetch: send, deltaTunnel: false }).result();
	expect(reply.content).toEqual([{ type: "text", text: "ok" }]);
	expect(reply.usage.input).toBe(10);
	expect(headers).toHaveLength(1);
	for (const key of ["x-omp-install-id", "x-omp-hostname", "x-omp-app"]) expect(headers[0]?.has(key)).toBe(false);
	gateway.mock.push(turn);
	const legacy = await gateway.post(
		"/v1/pi/stream",
		{ modelId: "local", context, stream: false },
		{ "x-omp-install-id": "old", "x-omp-hostname": "example", "x-omp-app": "legacy" },
	);
	expect(legacy.status).toBe(200);
	await legacy.json();
	expect(observe).not.toHaveBeenCalled();
});
