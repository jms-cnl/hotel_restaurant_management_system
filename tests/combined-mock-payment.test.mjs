import assert from "node:assert/strict";
import test from "node:test";
import { withRoomPrice } from "./helpers/room-price.mjs";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ createCombinedBookingController, updateCombinedBookingController, getCombinedBookingsController, getCombinedBookingByIdController, changeCombinedBookingStatusController }, { runWithRequest }] = await Promise.all([
    import("../dist/controllers/combined-booking.controller.js"),
    import("../dist/config/supabase.js"),
]);

const jsonResponse = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json", "Content-Range": "0-0/1", ...headers },
});
const reservations = [
    { reservation_type: "HOTEL", room_id: 7, check_in_date: "2999-12-10", check_out_date: "2999-12-12" },
    { reservation_type: "RESTAURANT", table_id: 9, reservation_date: "2999-12-11", start_time: "18:00", end_time: "19:00" },
];
const payload = (overrides = {}) => ({ user_id: "customer-1", reservations, ...overrides });

const invoke = async (controller, body = {}, params = {}, roleName = "Customer") => {
    const req = { body, params, query: {}, headers: { authorization: "Bearer request-token" }, auth: { user: { id: roleName === "Staff" ? "staff-1" : "customer-1" }, accessToken: "request-token", roleName } };
    const res = { statusCode: 200, body: undefined, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
    const originalError = console.error;
    console.error = () => undefined;
    try { await new Promise((resolve) => runWithRequest(req, () => { controller(req, res).then(resolve); })); }
    finally { console.error = originalError; }
    return res;
};

const withDatabase = async (action, { roleName = "Customer", targetUserId = "customer-1", responseRow, rpcStatus = "Pending" } = {}) => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1);
        const method = (init.method ?? "GET").toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ table, method, url, body });
        if (table === "reservation" && method === "GET" && url.searchParams.get("select") === "reservation_id,reservation_type") return jsonResponse([{ reservation_id: 1, reservation_type: "HOTEL" }]);
        if (table === "reservation" && method === "GET") return jsonResponse([]);
        if (table === "room" && method === "GET") return jsonResponse([{ hotel_id: 8 }]);
        if (table === "restaurant_table" && method === "GET") return jsonResponse([{ restaurant_id: 9 }]);
        if (table === "restaurant" && method === "GET") return jsonResponse([{ hotel_id: 8 }]);
        if (table === "user" && method === "GET") return new Response(JSON.stringify({ user_id: targetUserId, role: { role_name: "Customer" } }), { status: 200, headers: { "Content-Type": "application/vnd.pgrst.object+json" } });
        if (table === "staff_restaurant_assignment" && method === "GET") return jsonResponse([{ restaurant_id: 9 }]);
        if (table === "create_combined_booking" && method === "POST") {
            const payment = body.p_reservations[0];
            return jsonResponse({ combined_booking_id: 77, user_id: targetUserId, status: "Pending", payment_status: payment.payment_status, payment_reference: payment.payment_reference, reservations: body.p_reservations.map((child, index) => ({ ...child, reservation_id: index + 1, user_id: targetUserId, combined_booking_id: 77, status: "Pending" })) });
        }
        if (table === "change_combined_booking_status_with_history" && method === "POST") return jsonResponse({ combined_booking: { combined_booking_id: 77, status: rpcStatus, payment_status: "refunded", payment_reference: "MOCK-AB12CD34" }, reservations: [{ reservation_id: 1, user_id: targetUserId, payment_status: "refunded", payment_reference: "MOCK-AB12CD34" }] });
        if (table === "combined_booking" && method === "GET") {
            if (url.searchParams.has("combined_booking_id")) return jsonResponse(responseRow);
            return jsonResponse([responseRow]);
        }
        if (table === "notification" && method === "POST") return new Response(null, { status: 201 });
        throw new Error(`Unexpected database request: ${method} ${url}`);
    };
    globalThis.fetch = withRoomPrice(globalThis.fetch);
    try { return { result: await action(), calls }; }
    finally { globalThis.fetch = originalFetch; }
};

test("successful combined mock payment reaches the RPC and response with paid fields", async () => {
    const { result, calls } = await withDatabase(() => invoke(createCombinedBookingController, payload({ mock_payment: { result: "success" } })));
    const rpc = calls.find((call) => call.table === "create_combined_booking");
    assert.equal(result.statusCode, 201);
    assert.equal(rpc.body.p_reservations.length, 2);
    for (const row of rpc.body.p_reservations) {
        assert.equal(row.payment_status, "paid");
        assert.match(row.payment_reference, /^MOCK-[A-Z0-9]{8}$/);
    }
    assert.equal(result.body.payment_status, "paid");
    assert.match(result.body.payment_reference, /^MOCK-[A-Z0-9]{8}$/);
    assert.equal(result.body.reservations[0].payment_status, "paid");
});

test("failed mock payment returns 402 without calling the RPC", async () => {
    const { result, calls } = await withDatabase(() => invoke(createCombinedBookingController, payload({ mock_payment: { result: "failed" } })));
    assert.equal(result.statusCode, 402);
    assert.deepEqual(result.body, { error: "Payment failed" });
    assert.equal(calls.some((call) => call.table === "create_combined_booking"), false);
});

test("Customer missing payment is rejected; invalid shapes fail and Staff guest creation can be paid", async () => {
    const missing = await withDatabase(() => invoke(createCombinedBookingController, payload()));
    assert.equal(missing.result.statusCode, 400);
    assert.deepEqual(missing.result.body, { error: "Payment required" });
    assert.equal(missing.calls.some((call) => call.table === "create_combined_booking"), false);
    for (const mock_payment of [null, {}, { result: "unknown" }, { result: "success", extra: true }]) {
        const invalid = await withDatabase(() => invoke(createCombinedBookingController, payload({ mock_payment })));
        assert.equal(invalid.result.statusCode, 400);
        assert.deepEqual(invalid.result.body, { error: "Invalid mock payment" });
        assert.equal(invalid.calls.some((call) => call.table === "create_combined_booking"), false);
    }
    const staff = await withDatabase(() => invoke(createCombinedBookingController, payload({ user_id: "guest-2", mock_payment: { result: "success" } }), {}, "Staff"), { roleName: "Staff", targetUserId: "guest-2" });
    assert.equal(staff.result.statusCode, 201);
    assert.equal(staff.result.body.payment_status, "paid");
});

test("Staff and Admin can create unpaid combined bookings without mock payment", async () => {
    for (const roleName of ["Staff", "Admin"]) {
        const { result, calls } = await withDatabase(() => invoke(createCombinedBookingController, payload({ user_id: "guest-2" }), {}, roleName), { roleName, targetUserId: "guest-2" });
        const rpc = calls.find((call) => call.table === "create_combined_booking");
        assert.equal(result.statusCode, 201);
        assert.equal(rpc.body.p_reservations[0].payment_status, "unpaid");
        assert.equal(rpc.body.p_reservations[0].payment_reference, null);
    }
});

test("payment fields cannot be supplied directly on combined create or update", async () => {
    for (const field of ["payment_status", "payment_reference"]) {
        const create = await withDatabase(() => invoke(createCombinedBookingController, payload({ [field]: "paid" })));
        assert.equal(create.result.statusCode, 400);
        assert.deepEqual(create.result.body, { error: "Payment fields cannot be set directly" });
        assert.equal(create.calls.some((call) => call.table === "create_combined_booking"), false);
        const update = await invoke(updateCombinedBookingController, { [field]: "paid" }, { id: "77" });
        assert.equal(update.statusCode, 400);
        assert.deepEqual(update.body, { error: "Payment fields cannot be set directly" });
    }
});

test("combined list and detail include payment fields and paid status cancellation remains supported", async () => {
    const row = { combined_booking_id: 77, status: "Confirmed", payment_status: "paid", payment_reference: "MOCK-AB12CD34", reservation: [{ reservation_id: 1, payment_status: "paid", payment_reference: "MOCK-AB12CD34", reservation_type: "RESTAURANT", restaurant_table: { restaurant_id: 9 } }] };
    for (const result of [
        (await withDatabase(() => invoke(getCombinedBookingsController), { responseRow: row })).result,
        (await withDatabase(() => invoke(getCombinedBookingByIdController, {}, { id: "77" }), { responseRow: row })).result,
    ]) {
        assert.equal(result.statusCode, 200);
        const booking = Array.isArray(result.body) ? result.body[0] : result.body;
        assert.equal(booking.payment_status, "paid");
        assert.equal(booking.payment_reference, "MOCK-AB12CD34");
        assert.equal(booking.reservation[0].payment_status, "paid");
    }
    const cancelled = await withDatabase(() => invoke(changeCombinedBookingStatusController, { status: "Cancelled" }, { id: "77" }, "Staff"), { roleName: "Staff", rpcStatus: "Cancelled" });
    assert.equal(cancelled.result.statusCode, 200);
    assert.equal(cancelled.result.body.payment_status, "refunded");
    assert.equal(cancelled.calls.some((call) => call.table === "change_combined_booking_status_with_history"), true);
});
