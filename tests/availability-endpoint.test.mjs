import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ default: availabilityRouter }, { getAvailabilityController }, { runWithRequest }] = await Promise.all([
    import("../dist/routes/availability.routes.js"),
    import("../dist/controllers/availability.controller.js"),
    import("../dist/config/supabase.js"),
]);

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" },
});
const response = () => ({ statusCode: 200, body: undefined, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, clearCookie() { return this; } });
const query = { check_in: "2999-12-10", check_out: "2999-12-12", reservation_date: "2999-12-11", start_time: "18:00", end_time: "19:00" };
const endpoint = availabilityRouter.stack.find((layer) => layer.route?.path === "/" && layer.route.methods.get)?.route;

const invoke = async (roleName, queryParams = query, fetchOptions = {}) => {
    const req = { method: "GET", headers: {}, query: queryParams, auth: { roleName, user: { id: "staff-or-customer" }, accessToken: "request-token" } };
    const res = response();
    const calls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const method = String(init.method ?? "GET").toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url, method, body });
        if (url.pathname.endsWith("/rpc/get_unavailable_resources")) {
            if (fetchOptions.rpcError) return jsonResponse(fetchOptions.rpcError, fetchOptions.rpcStatus ?? 400);
            const rows = fetchOptions.rows ?? [
                { resource_type: "room", resource_id: 11 },
                { resource_type: "table", resource_id: 2 },
                { resource_type: "table", resource_id: 4 },
            ];
            return jsonResponse(fetchOptions.rows ? rows : rows.filter((row) => row.resource_type === "room" ? body.p_check_in !== null : body.p_reservation_date !== null));
        }
        if (url.pathname.endsWith("/staff_restaurant_assignment")) return jsonResponse([{ restaurant_id: 9 }]);
        if (url.pathname.endsWith("/restaurant_table")) return jsonResponse([{ table_id: 2 }]);
        return jsonResponse({ message: "database secret" }, 500);
    };
    try {
        let roleAllowed = false;
        await endpoint.stack[0].handle(req, res, () => { roleAllowed = true; });
        if (roleAllowed) await new Promise((resolve) => runWithRequest(req, () => getAvailabilityController(req, res).then(resolve)));
    } finally { globalThis.fetch = originalFetch; }
    return { res, calls };
};

test("availability route rejects unauthenticated requests", async () => {
    const authLayer = availabilityRouter.stack.find((layer) => !layer.route);
    assert.ok(authLayer);
    const req = { method: "GET", headers: {}, path: "/" };
    const res = response();
    await authLayer.handle(req, res, () => undefined);
    assert.equal(res.statusCode, 401);
});

test("availability accepts room-only and dining-only date groups", async () => {
    for (const [params, expectedParams, expectedBody] of [
        [{ check_in: "2999-12-10", check_out: "2999-12-12" }, { p_check_in: "2999-12-10", p_check_out: "2999-12-12", p_reservation_date: null, p_start_time: null, p_end_time: null }, { unavailableRoomIds: [11], unavailableTableIds: [] }],
        [{ reservation_date: "2999-12-11", start_time: "18:00", end_time: "19:00" }, { p_check_in: null, p_check_out: null, p_reservation_date: "2999-12-11", p_start_time: "18:00", p_end_time: "19:00" }, { unavailableRoomIds: [], unavailableTableIds: [2, 4] }],
    ]) {
        const { res, calls } = await invoke("Admin", params);
        assert.equal(res.statusCode, 200);
        assert.deepEqual(res.body, expectedBody);
        assert.deepEqual(calls.find((call) => call.url.pathname.endsWith("/rpc/get_unavailable_resources")).body, expectedParams);
    }
    const empty = await invoke("Admin", {});
    assert.equal(empty.res.statusCode, 400);
    assert.deepEqual(empty.res.body, { message: "Provide hotel dates or dining date and times" });
});

test("Customer, Staff, and Admin receive only availability IDs and the RPC gets the query dates", async () => {
    for (const roleName of ["Customer", "Staff", "Admin"]) {
        const { res, calls } = await invoke(roleName);
        assert.equal(res.statusCode, 200);
        assert.deepEqual(res.body, {
            unavailableRoomIds: [11],
            unavailableTableIds: roleName === "Staff" ? [2] : [2, 4],
        });
        const rpc = calls.find((call) => call.url.pathname.endsWith("/rpc/get_unavailable_resources"));
        assert.deepEqual(rpc.body, {
            p_check_in: "2999-12-10", p_check_out: "2999-12-12",
            p_reservation_date: "2999-12-11", p_start_time: "18:00", p_end_time: "19:00",
        });
    }
    const denied = await invoke("Other");
    assert.equal(denied.res.statusCode, 403);
    assert.deepEqual(denied.res.body, { message: "Insufficient permissions" });
});

for (const [label, params, expectedMessage] of [
    ["invalid date", { check_in: "bad-date", check_out: "2999-12-12" }, "Hotel check-in and check-out dates are invalid or out of order"],
    ["past date", { check_in: "2000-01-01", check_out: "2000-01-02" }, "Reservation must start in the future"],
    ["short hotel range", { check_in: "2999-12-10", check_out: "2999-12-10" }, "Hotel check-in and check-out dates are invalid or out of order"],
    ["invalid dining range", { reservation_date: "2999-12-10", start_time: "18:00", end_time: "18:00" }, "Restaurant reservation date or time range is invalid"],
    ["dining outside hotel stay", { ...query, reservation_date: "2999-12-13" }, "Dining date must be within the hotel stay"],
]) {
    test(`availability rejects ${label} with the booking validation message`, async () => {
        const { res, calls } = await invoke("Customer", params);
        assert.equal(res.statusCode, 400);
        assert.deepEqual(res.body, { message: expectedMessage });
        assert.equal(calls.some((call) => call.url.pathname.endsWith("/rpc/get_unavailable_resources")), false);
    });
}

test("availability maps RPC validation and unexpected errors to safe responses", async () => {
    const invalid = await invoke("Customer", query, { rpcError: { code: "22023", message: "database detail" } });
    assert.equal(invalid.res.statusCode, 400);
    assert.deepEqual(invalid.res.body, { message: "Invalid availability date or time range" });
    const forbidden = await invoke("Customer", query, { rpcError: { code: "42501", message: "database detail" } });
    assert.equal(forbidden.res.statusCode, 403);
    assert.deepEqual(forbidden.res.body, { message: "Not authorized to check availability" });
    const failed = await invoke("Customer", query, { rpcError: { code: "XX000", message: "database secret" }, rpcStatus: 500 });
    assert.equal(failed.res.statusCode, 500);
    assert.deepEqual(failed.res.body, { message: "Failed to check availability" });
});
