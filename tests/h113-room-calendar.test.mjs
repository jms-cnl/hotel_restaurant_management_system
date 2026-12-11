import assert from "node:assert/strict";
import test from "node:test";
import { manilaDate } from "./helpers/dates.mjs";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ default: availabilityRouter }, { getRoomCalendarController }, { runWithRequest }] = await Promise.all([
    import("../dist/routes/availability.routes.js"),
    import("../dist/controllers/availability.controller.js"),
    import("../dist/config/supabase.js"),
]);

const FROM = manilaDate(30);
const TO = manilaDate(65);
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" } });
const response = () => ({ statusCode: 200, body: undefined, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, clearCookie() { return this; } });
const endpoint = availabilityRouter.stack.find((layer) => layer.route?.path === "/calendar" && layer.route.methods.get)?.route;

const invoke = async (roleName, query, { rows = [], rpcError, rpcStatus = 400 } = {}) => {
    const req = { method: "GET", headers: {}, query, auth: { roleName, user: { id: "someone" }, accessToken: "request-token" } };
    const res = response();
    const calls = [];
    const originalFetch = globalThis.fetch;
    const originalError = console.error;
    console.error = () => undefined;
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : undefined, authorization: new Headers(init.headers).get("Authorization") });
        if (url.pathname.endsWith("/rpc/get_room_booked_dates")) return rpcError ? jsonResponse(rpcError, rpcStatus) : jsonResponse(rows);
        return jsonResponse({ message: "database secret" }, 500);
    };
    try {
        let roleAllowed = false;
        await endpoint.stack[0].handle(req, res, () => { roleAllowed = true; });
        if (roleAllowed) await new Promise((resolve) => runWithRequest(req, () => getRoomCalendarController(req, res).then(resolve)));
    } finally { globalThis.fetch = originalFetch; console.error = originalError; }
    return { res, calls };
};

test("calendar route is on the availability router behind authentication", async () => {
    assert.ok(endpoint, "GET /calendar is registered");
    const authLayer = availabilityRouter.stack.find((layer) => !layer.route);
    const res = response();
    await authLayer.handle({ method: "GET", headers: {}, path: "/calendar" }, res, () => undefined);
    assert.equal(res.statusCode, 401);
});

test("Customer, Staff and Admin get sorted, de-duplicated booked dates and only dates", async () => {
    const rows = [{ booked_date: manilaDate(33) }, { booked_date: manilaDate(31) }, { booked_date: manilaDate(31) }, { booked_date: manilaDate(32), guest: "PRIVATE" }];
    for (const roleName of ["Customer", "Staff", "Admin"]) {
        const { res, calls } = await invoke(roleName, { room_id: "7", from: FROM, to: TO }, { rows });
        assert.equal(res.statusCode, 200);
        assert.deepEqual(res.body, { roomId: 7, from: FROM, to: TO, bookedDates: [manilaDate(31), manilaDate(32), manilaDate(33)] });
        assert.deepEqual(calls[0].body, { p_room_id: 7, p_from: FROM, p_to: TO });
        assert.equal(calls[0].authorization, "Bearer request-token", "request-scoped client");
    }
    const denied = await invoke("Other", { room_id: "7", from: FROM, to: TO });
    assert.equal(denied.res.statusCode, 403);
});

test("calendar drops dates outside [from, to) that the database might return", async () => {
    const { res } = await invoke("Customer", { room_id: "7", from: FROM, to: TO }, { rows: [{ booked_date: manilaDate(29) }, { booked_date: TO }, { booked_date: FROM }] });
    assert.deepEqual(res.body.bookedDates, [FROM]);
});

for (const [label, query, message] of [
    ["missing room", { from: FROM, to: TO }, "room_id must be a positive whole number"],
    ["zero room", { room_id: "0", from: FROM, to: TO }, "room_id must be a positive whole number"],
    ["text room", { room_id: "7a", from: FROM, to: TO }, "room_id must be a positive whole number"],
    ["repeated room", { room_id: ["7", "8"], from: FROM, to: TO }, "room_id must be a positive whole number"],
    ["bad date", { room_id: "7", from: "2030-02-30", to: TO }, "from and to must be dates in YYYY-MM-DD format"],
    ["missing to", { room_id: "7", from: FROM }, "from and to must be dates in YYYY-MM-DD format"],
    ["reversed range", { room_id: "7", from: TO, to: FROM }, "to must be after from"],
    ["empty range", { room_id: "7", from: FROM, to: FROM }, "to must be after from"],
    ["over 93 days", { room_id: "7", from: FROM, to: manilaDate(30 + 94) }, "The calendar range must not exceed 93 days"],
]) {
    test(`calendar rejects ${label} with 400 before calling the database`, async () => {
        const { res, calls } = await invoke("Customer", query);
        assert.equal(res.statusCode, 400);
        assert.deepEqual(res.body, { message });
        assert.equal(calls.length, 0);
    });
}

test("calendar accepts exactly 93 days and past months (the visible month may start before today)", async () => {
    const full = await invoke("Customer", { room_id: "7", from: FROM, to: manilaDate(30 + 93) });
    assert.equal(full.res.statusCode, 200);
    const past = await invoke("Customer", { room_id: "7", from: manilaDate(-10), to: manilaDate(5) });
    assert.equal(past.res.statusCode, 200);
});

test("calendar maps 22023 to 400, 42501 to 403 and anything else to a safe 500", async () => {
    const query = { room_id: "7", from: FROM, to: TO };
    const invalid = await invoke("Customer", query, { rpcError: { code: "22023", message: "database detail" } });
    assert.equal(invalid.res.statusCode, 400);
    assert.deepEqual(invalid.res.body, { message: "Invalid calendar date range" });
    const forbidden = await invoke("Customer", query, { rpcError: { code: "42501", message: "database detail" } });
    assert.equal(forbidden.res.statusCode, 403);
    assert.deepEqual(forbidden.res.body, { message: "Not authorized to check availability" });
    const failed = await invoke("Customer", query, { rpcError: { code: "XX000", message: "database secret" }, rpcStatus: 500 });
    assert.equal(failed.res.statusCode, 500);
    assert.deepEqual(failed.res.body, { message: "Failed to load the room calendar" });
});
