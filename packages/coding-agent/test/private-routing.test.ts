import { expect, test } from "bun:test";
import { trustedRoleChain } from "../src/config/model-resolver";
import { Settings } from "../src/config/settings";
import { getTestModel } from "./helpers/model-fixtures";

test("only a trusted explicit role can send side work to an unrelated endpoint", () => {
	const active = getTestModel("openai");
	const other = getTestModel("anthropic");
	const pool = [other, { ...active, baseUrl: "https://other.invalid" }];
	expect(trustedRoleChain("tiny", Settings.isolated(), pool, active)).toEqual([]);
	const settings = Settings.isolated({ modelRoles: { tiny: `${other.provider}/${other.id}` } });
	expect(trustedRoleChain("tiny", settings, pool, active).map(entry => entry.model.provider)).toEqual([
		other.provider,
	]);
});
