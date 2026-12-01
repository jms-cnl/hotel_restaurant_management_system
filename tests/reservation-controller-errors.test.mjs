import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ createReservationController, updateReservationController }, { runWithRequest }] = await Promise.all([
    import("../dist/controllers/reservation.controller.js"),
    import("../dist/config/supabase.js"),
]);

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" },
});

const invoke = async (controller, body, params = {}, fetchImpl = async () => jsonResponse([])) => {
    const oldFetch = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    const req = { body, params, headers: {}, auth: { user: { id: "customer-1" }, accessToken: "request-token" } };
    const res = {
        statusCode: 200,
        body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(value) { this.body = value; return this; },
    };
    const oldError = console.error;
    console.error = () => undefined;
    try {
        await new Promise((resolve) => runWithRequest(req, () => { controller(req, res).then(resolve); }));
    } finally {
        console.error = oldError;
        globalThis.fetch = oldFetch;
    }
    return res;
};

const hotel = (overrides = {}) => ({
    user_id: "customer-1", reservation_type: "HOTEL", room_id: 1, table_id: null,
    check_in_date: "2999-12-10", check_out_date: "2999-12-12", ...overrides,
});

const dining = (overrides = {}) => ({
    user_id: "customer-1", reservation_type: "RESTAURANT", room_id: null, table_id: 2,
    reservation_date: "2999-12-10", start_time: "18:00", end_time: "19:00", ...overrides,
});

const currentHotel = hotel({ reservation_id: 12, status: "Pending", combined_booking_id: null });

test("reservation create returns the specific past-start validation message", async () => {
    const result = await invoke(createReservationController, hotel({ check_in_date: "2000-01-01" }));
    assert.equal(result.statusCode, 400);
    assert.deepEqual(result.body, { message: "Reservation must start in the future" });
});

test("reservation create returns the specific invalid time-range message", async () => {
    const result = await invoke(createReservationController, dining({ end_time: "17:59" }));
    assert.equal(result.statusCode, 400);
    assert.deepEqual(result.body, { message: "Restaurant reservation date or time range is invalid" });
});

test("reservation create preserves the availability conflict message and status", async () => {
    const fetchImpl = async (input, init = {}) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/reservation") && init.method === "POST") {
            return jsonResponse({ code: "23P01", message: "exclusion constraint conflict" }, 409);
        }
        return jsonResponse([]);
    };
    const result = await invoke(createReservationController, hotel({ mock_payment: { result: "success" } }), {}, fetchImpl);
    assert.equal(result.statusCode, 409);
    assert.deepEqual(result.body, { message: "This room or table is already booked for that time." });
});

test("reservation create keeps unexpected errors generic", async () => {
    const result = await invoke(createReservationController, hotel({ mock_payment: { result: "success" } }), {}, async () => jsonResponse({ message: "database secret" }, 500));
    assert.equal(result.statusCode, 500);
    assert.deepEqual(result.body, { message: "Failed to create reservation" });
});

test("reservation update returns its specific validation message and status", async () => {
    const fetchImpl = async (input) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/reservation") && url.searchParams.get("select") === "*") return jsonResponse(currentHotel);
        return jsonResponse([]);
    };
    const result = await invoke(updateReservationController, { check_in_date: "2000-01-01" }, { id: "12" }, fetchImpl);
    assert.equal(result.statusCode, 400);
    assert.deepEqual(result.body, { message: "Reservation must start in the future" });
});

test("reservation update keeps unexpected errors generic", async () => {
    const result = await invoke(updateReservationController, {}, { id: "12" }, async () => jsonResponse({ message: "database secret" }, 500));
    assert.equal(result.statusCode, 500);
    assert.deepEqual(result.body, { message: "Failed to update reservation" });
});
