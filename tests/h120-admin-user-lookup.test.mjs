import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ default: router }, controller] = await Promise.all([
    import("../dist/routes/admin-user.routes.js"),
    import("../dist/controllers/admin-user.controller.js"),
]);

const request = (query, roleName = "Admin") => ({ body: {}, params: {}, query, headers: {}, auth: { roleName, user: { id: "admin-1" }, accessToken: "admin-token" } });
const response = () => ({ statusCode: 200, body: undefined, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });

const withUsers = async (rows, action) => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        calls.push({ url, method: (init.method ?? "GET").toUpperCase() });
        const email = url.searchParams.get("email");
        if (email) {
            const wanted = email.replace(/^ilike\./, "").replace(/\\(.)/g, "$1").toLowerCase();
            return new Response(JSON.stringify(rows.filter((row) => row.email.toLowerCase() === wanted)), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        return new Response(null, { status: 200, headers: { "Content-Range": "*/42" } });
    };
    const originalError = console.error;
    console.error = () => undefined;
    try { return { result: await action(), calls }; }
    finally { globalThis.fetch = originalFetch; console.error = originalError; }
};

const staffRow = { user_id: "u-7", first_name: "Rhea", last_name: "Santos", email: "Rhea.Santos@Example.test", role: { role_name: "Staff" } };

test("H120 lookup and summary routes are Admin only", () => {
    for (const path of ["/lookup", "/summary"]) {
        const route = router.stack.find((layer) => layer.route?.path === path && layer.route.methods.get)?.route;
        assert.ok(route, path);
        for (const roleName of ["Staff", "Customer"]) {
            const res = response();
            let nextCalled = false;
            route.stack[0].handle(request({}, roleName), res, () => { nextCalled = true; });
            assert.equal(res.statusCode, 403);
            assert.equal(nextCalled, false);
        }
        let adminNext = false;
        route.stack[0].handle(request({}), response(), () => { adminNext = true; });
        assert.equal(adminNext, true);
    }
});

test("H120 lookup is a trimmed, exact, case-insensitive email match returning one user", async () => {
    const { result, calls } = await withUsers([staffRow], async () => {
        const res = response();
        await controller.lookupAdminUserController(request({ email: "  rhea.santos@example.TEST " }), res);
        return res;
    });
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.body, { user_id: "u-7", first_name: "Rhea", last_name: "Santos", email: "Rhea.Santos@Example.test", role: "Staff" });
    assert.equal(calls[0].url.searchParams.get("email"), "ilike.rhea.santos@example.TEST");
    const wildcard = await withUsers([staffRow], async () => { const res = response(); await controller.lookupAdminUserController(request({ email: "r_ea%@example.test" }), res); return res; });
    assert.equal(wildcard.calls[0].url.searchParams.get("email"), "ilike.r\\_ea\\%@example.test", "LIKE wildcards are escaped");
});

test("H120 lookup: unknown email is 404, invalid email is 400", async () => {
    const missing = await withUsers([staffRow], async () => { const res = response(); await controller.lookupAdminUserController(request({ email: "nobody@example.test" }), res); return res; });
    assert.equal(missing.result.statusCode, 404);
    assert.deepEqual(missing.result.body, { message: "No registered user with that email." });
    for (const email of [undefined, "", "not-an-email"]) {
        const invalid = await withUsers([staffRow], async () => { const res = response(); await controller.lookupAdminUserController(request({ email }), res); return res; });
        assert.equal(invalid.result.statusCode, 400, String(email));
        assert.equal(invalid.calls.length, 0);
    }
});

test("H120 summary returns the user and Staff counts", async () => {
    const { result } = await withUsers([], async () => { const res = response(); await controller.getAdminUserSummaryController(request({}), res); return res; });
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.body, { users: 42, staff: 42 });
});
