import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "test-publishable-key";
const requests = [];
globalThis.fetch = async (input, init = {}) => {
    requests.push({ url: String(input), headers: new Headers(init.headers) });
    return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json", "Content-Range": "0-0/0" } });
};
const { getRequestSupabase } = await import("../dist/config/supabase.js");

test("request-scoped client ignores a client-sent bearer token", async () => {
    await getRequestSupabase({ headers: { authorization: "Bearer client-token" }, params: {}, query: {} }).from("hotel").select("hotel_id");
    assert.equal(requests.length, 1);
    assert.notEqual(requests[0].headers.get("authorization"), "Bearer client-token");
});
