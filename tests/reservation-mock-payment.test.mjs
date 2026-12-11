import assert from "node:assert/strict";
import test from "node:test";
import { withRoomPrice } from "./helpers/room-price.mjs";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ createReservationController, updateReservationController, getReservationsController, getReservationByIdController, changeReservationStatusController, deleteReservationController }, { runWithRequest }] = await Promise.all([
    import("../dist/controllers/reservation.controller.js"),
    import("../dist/config/supabase.js"),
]);

const jsonResponse = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Content-Range": "0-0/1", ...headers },
});

const hotelReservation = (overrides = {}) => ({
    user_id: "customer-1", reservation_type: "HOTEL", room_id: 7, table_id: null,
    check_in_date: "2999-12-10", check_out_date: "2999-12-12", ...overrides,
});

const invoke = async (controller, body = {}, params = {}, options = {}) => {
    const req = {
        body, params, query: {}, headers: { authorization: "Bearer request-token" },
        auth: { user: { id: options.userId ?? "customer-1" }, accessToken: "request-token", roleName: options.roleName ?? "Customer" },
    };
    const res = {
        statusCode: 200, body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(value) { this.body = value; return this; },
    };
    const originalError = console.error;
    console.error = () => undefined;
    try { await new Promise((resolve) => runWithRequest(req, () => { controller(req, res).then(resolve); })); }
    finally { console.error = originalError; }
    return res;
};

const withDatabase = async (action, { currentStatus = "Pending", currentPaymentStatus = "unpaid", listRows } = {}) => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    let insertedReservation;
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1);
        const method = (init.method ?? "GET").toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ table, method, url, body });
        if (table === "reservation" && method === "GET" && url.searchParams.get("select")?.includes("reservation_id,check_in_date")) return jsonResponse([]);
        if (table === "reservation" && method === "GET" && url.searchParams.get("select") === "status") return jsonResponse({ status: currentStatus });
        if (table === "reservation" && method === "GET" && url.searchParams.get("select")?.startsWith("*,")) {
            if (url.searchParams.has("reservation_id")) return jsonResponse(listRows?.[0] ?? { ...hotelReservation(), reservation_id: 12, status: currentStatus, payment_status: currentPaymentStatus, payment_reference: currentPaymentStatus === "paid" ? "MOCK-AB12CD34" : null });
            return jsonResponse(listRows ?? []);
        }
        if (table === "reservation" && method === "POST") {
            insertedReservation = { ...body, reservation_id: 12, status: "Pending" };
            return jsonResponse(insertedReservation, 201);
        }
        if (table === "reservation" && method === "PATCH") return jsonResponse({ ...body, reservation_id: 12 });
        if (table === "change_reservation_status_with_history" && method === "POST") {
            const status = body.p_status;
            const refunded = currentPaymentStatus === "paid" && ["Rejected", "Cancelled"].includes(status);
            return jsonResponse({ reservation_id: 12, user_id: "customer-1", status, payment_status: refunded ? "refunded" : currentPaymentStatus, payment_reference: currentPaymentStatus === "paid" ? "MOCK-AB12CD34" : null });
        }
        if (["notification", "reservation_status_history"].includes(table) && method === "POST") return new Response(null, { status: 201 });
        if (table === "staff_restaurant_assignment" && method === "GET") return jsonResponse([]);
        if (["room", "restaurant_table"].includes(table) && method === "GET") return jsonResponse([{ hotel_id: 8, restaurant_id: 9 }]);
        throw new Error(`Unexpected database request: ${method} ${url}`);
    };
    globalThis.fetch = withRoomPrice(globalThis.fetch);
    try { return { result: await action(), calls, get insertedReservation() { return insertedReservation; } }; }
    finally { globalThis.fetch = originalFetch; }
};

test("successful mock payment creates a paid reservation with an 8-character reference", async () => {
    const { result, insertedReservation, calls } = await withDatabase(() => invoke(createReservationController, hotelReservation({ mock_payment: { result: "success" } })));
    assert.equal(result.statusCode, 201, JSON.stringify({ body: result.body, calls: calls.map((call) => ({ table: call.table, method: call.method, url: call.url.toString() })) }));
    assert.equal(insertedReservation.payment_status, "paid");
    assert.match(insertedReservation.payment_reference, /^MOCK-[A-Z0-9]{8}$/);
    const notifications = calls.filter((call) => call.table === "notification" && call.method === "POST");
    assert.equal(notifications.length, 1);
    assert.deepEqual(notifications[0].body, {
        user_id: "customer-1", reservation_id: 12, title: "Reservation created",
        message: "Your reservation has been created and is pending confirmation.",
        type: "RESERVATION_CREATED", is_read: false,
    });
});

test("failed mock payment returns 402 and inserts no reservation", async () => {
    const { result, calls } = await withDatabase(() => invoke(createReservationController, hotelReservation({ mock_payment: { result: "failed" } })));
    assert.equal(result.statusCode, 402);
    assert.deepEqual(result.body, { error: "Payment failed" });
    assert.equal(calls.some((call) => call.table === "reservation" && call.method === "POST"), false);
});

test("Customer missing mock payment returns Payment required without inserting", async () => {
    const { result, calls } = await withDatabase(() => invoke(createReservationController, hotelReservation()));
    assert.equal(result.statusCode, 400);
    assert.deepEqual(result.body, { error: "Payment required" });
    assert.equal(calls.some((call) => call.table === "reservation" && call.method === "POST"), false);
});

test("Staff and Admin can create unpaid reservations without mock payment", async () => {
    for (const roleName of ["Staff", "Admin"]) {
        const { result, insertedReservation } = await withDatabase(() => invoke(createReservationController, hotelReservation(), {}, { roleName }));
        assert.equal(result.statusCode, 201);
        assert.equal(insertedReservation.payment_status, "unpaid");
        assert.equal(insertedReservation.payment_reference, null);
    }
});

test("invalid mock payment shapes return 400", async () => {
    for (const mock_payment of [null, "success", {}, { result: "pending" }, { result: "success", card_number: "4111111111111111" }]) {
        const { result, calls } = await withDatabase(() => invoke(createReservationController, hotelReservation({ mock_payment })));
        assert.equal(result.statusCode, 400);
        assert.deepEqual(result.body, { error: "Invalid mock payment" });
        assert.equal(calls.some((call) => call.table === "reservation" && call.method === "POST"), false);
    }
    const { result } = await withDatabase(() => invoke(createReservationController, hotelReservation({ card_number: "4111111111111111" })));
    assert.equal(result.statusCode, 400);
    assert.deepEqual(result.body, { error: "Card details are not accepted" });
});

test("clients cannot set payment fields directly on create or update", async () => {
    for (const body of [
        hotelReservation({ payment_status: "paid" }),
        hotelReservation({ payment_reference: "MOCK-AB12CD34" }),
    ]) {
        const { result, calls } = await withDatabase(() => invoke(createReservationController, body));
        assert.equal(result.statusCode, 400);
        assert.deepEqual(result.body, { error: "Payment fields cannot be set directly" });
        assert.equal(calls.some((call) => call.table === "reservation" && call.method === "POST"), false);
    }
    for (const body of [{ payment_status: "refunded" }, { payment_reference: null }]) {
        const result = await invoke(updateReservationController, body, { id: "12" });
        assert.equal(result.statusCode, 400);
        assert.deepEqual(result.body, { error: "Payment fields cannot be set directly" });
    }
});

test("paid reservations are refunded on Rejected and Customer Cancelled status transitions", async () => {
    const rejected = await withDatabase(() => invoke(changeReservationStatusController, { status: "Rejected" }, { id: "12" }, { roleName: "Staff" }), { currentPaymentStatus: "paid" });
    assert.equal(rejected.result.statusCode, 200);
    assert.equal(rejected.result.body.payment_status, "refunded");
    const cancelled = await withDatabase(() => invoke(deleteReservationController, {}, { id: "12" }, { roleName: "Customer" }), { currentPaymentStatus: "paid" });
    assert.equal(cancelled.result.statusCode, 200);
    assert.equal(cancelled.result.body.payment_status, "refunded");
});

test("unpaid reservations remain unpaid when cancelled", async () => {
    const { result } = await withDatabase(() => invoke(deleteReservationController, {}, { id: "12" }, { roleName: "Customer" }));
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.payment_status, "unpaid");
});

test("reservation list and detail responses include payment fields", async () => {
    const row = { ...hotelReservation(), reservation_id: 12, status: "Confirmed", payment_status: "paid", payment_reference: "MOCK-AB12CD34" };
    for (const roleName of ["Customer", "Staff", "Admin"]) {
        const list = await withDatabase(() => invoke(getReservationsController, {}, {}, { roleName }), { listRows: [row] });
        const detail = await withDatabase(() => invoke(getReservationByIdController, {}, { id: "12" }, { roleName }), { listRows: [row] });
        for (const result of [list.result, detail.result]) {
            assert.equal(result.statusCode, 200);
            const reservation = Array.isArray(result.body) ? result.body[0] : result.body;
            assert.equal(reservation.payment_status, "paid");
            assert.equal(reservation.payment_reference, "MOCK-AB12CD34");
        }
    }
});
