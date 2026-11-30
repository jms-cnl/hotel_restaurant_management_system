import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ default: router }, { runWithRequest }] = await Promise.all([
    import("../dist/routes/staff-customer.routes.js"),
    import("../dist/config/supabase.js"),
]);
const customers = [
    { user_id: "customer-1", first_name: "Ada", last_name: "Lovelace", email: "ada@example.test", role: { role_name: "Customer" }, phone: "private", address: "private" },
    { user_id: "customer-2", first_name: "Grace", last_name: "Hopper", email: "grace@example.test", role: { role_name: "Customer" } },
    { user_id: "staff-1", first_name: "Staff", last_name: "User", email: "staff@example.test", role: { role_name: "Staff" } },
    ...Array.from({ length: 22 }, (_, index) => ({ user_id: `customer-${index + 3}`, first_name: `Recent${index}`, last_name: "Customer", email: `recent${index}@example.test`, role: { role_name: "Customer" } })),
];
const jsonResponse = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json", "Content-Range": `0-0/${body.length}` } });
const invoke = async ({ roleName = "Staff", authenticated = true, query = {} } = {}) => {
    const route = router.stack.find((layer) => layer.route?.path === "/" && layer.route.methods.get);
    assert.ok(route, "GET / staff customer route exists");
    const req = { method: "GET", originalUrl: "/api/staff/customers", baseUrl: "/api/staff/customers", path: "/", query, params: {}, body: {}, headers: {}, ...(authenticated ? { auth: { roleName, user: { id: `${roleName.toLowerCase()}-1` }, accessToken: "test-token" } } : {}) };
    const res = { statusCode: 200, body: undefined, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    const previousFetch = globalThis.fetch;
    let queryUrl;
    globalThis.fetch = async (input) => {
        queryUrl = new URL(String(input));
        const q = queryUrl.searchParams.get("or")?.match(/%([^%]+)%/)?.[1]?.toLowerCase();
        let rows = customers.filter((row) => row.role.role_name === "Customer");
        if (q) rows = rows.filter((row) => `${row.first_name} ${row.last_name} ${row.email}`.toLowerCase().includes(q));
        return jsonResponse(rows.slice(0, Number(queryUrl.searchParams.get("limit") ?? 20)));
    };
    const authLayer = router.stack.find((layer) => !layer.route);
    const handlers = [...(!authenticated && authLayer ? [authLayer.handle] : []), ...route.route.stack.map((layer) => layer.handle)];
    const run = async (index = 0) => {
        if (index >= handlers.length || res.body !== undefined) return;
        let advanced = false;
        await new Promise((resolve, reject) => {
            try { Promise.resolve(handlers[index](req, res, () => { advanced = true; resolve(); })).then(() => { if (!advanced) resolve(); }, reject); }
            catch (error) { reject(error); }
        });
        if (advanced) await run(index + 1);
    };
    try { await new Promise((resolve, reject) => runWithRequest(req, () => run().then(resolve, reject))); }
    finally { globalThis.fetch = previousFetch; }
    return { response: res, queryUrl };
};
test("Staff customer lookup returns only customer id, full_name, and email", async () => {
    const { response, queryUrl } = await invoke();
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.length, 20);
    assert.deepEqual(response.body[0], { id: "customer-1", full_name: "Ada Lovelace", email: "ada@example.test" });
    assert.deepEqual(Object.keys(response.body[0]).sort(), ["email", "full_name", "id"]);
    assert.equal(queryUrl.searchParams.get("role.role_name"), "eq.Customer");
    assert.equal(queryUrl.searchParams.get("order"), "created_at.desc");
});
test("Staff customer lookup filters q and limits results to 20", async () => {
    const { response, queryUrl } = await invoke({ query: { q: "Grace Hopper" } });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.map(({ id }) => id), ["customer-2"]);
    assert.match(queryUrl.searchParams.get("or"), /email\.ilike/);
    assert.equal(queryUrl.searchParams.get("limit"), "20");
});

test("Customer is forbidden and logged-out users are unauthenticated", async () => {
    assert.equal((await invoke({ roleName: "Customer" })).response.statusCode, 403);
    assert.equal((await invoke({ authenticated: false })).response.statusCode, 401);
    assert.equal((await invoke({ roleName: "Admin" })).response.statusCode, 200);
});
