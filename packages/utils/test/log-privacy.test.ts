import { expect, test } from "bun:test";
import { registerLogSink, warn } from "../src/logger";

test("a log sink receives diagnostic detail but no credentials, request data, or signed URL query", () => {
	let output = "";
	const stop = registerLogSink(event => {
		output = JSON.stringify(event);
	});
	try {
		warn("request https://test.invalid/a?sig=private1", {
			nested: { apiKey: "private2", cookie: "private3" },
			body: "private4",
			error: new Error("Bearer private5"),
			status: 403,
		});
		expect(output).not.toContain("private");
		expect(output).toContain("403");
		expect(output).toContain("test.invalid/a");
	} finally {
		stop();
	}
});
