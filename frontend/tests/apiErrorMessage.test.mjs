import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("API error conversion rejects with the backend message and status", async () => {
    const source = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
    const helper = source.match(/const errorFromResponse = \(response: Response, body: unknown\) => \{[\s\S]*?\n\};/);
    assert.ok(helper, "shared response error converter exists");
    assert.match(source, /if \(!response\.ok\)[\s\S]*?throw errorFromResponse\(response, body\)/);

    const executable = helper[0]
        .replace("(response: Response, body: unknown)", "(response, body)")
        .replace(" as ApiError", "");
    const errorFromResponse = new Function(`${executable}; return errorFromResponse;`)();
    const error = errorFromResponse(new Response(null, { status: 400 }), { message: "Reservation must start in the future" });

    assert.equal(error.message, "Reservation must start in the future");
    assert.equal(error.status, 400);
});
