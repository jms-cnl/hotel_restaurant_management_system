import assert from "node:assert/strict";
import test from "node:test";
import { withRoomPrice } from "./helpers/room-price.mjs";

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
    globalThis.fetch = withRoomPrice(fetchImpl);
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

test("reservation create names a room or dining table after the RPC identifies a conflict", async () => {
    const cases = [
        [hotel({ mock_payment: { result: "success" } }), [{ resource_type: "room", resource_id: 1 }], "Room 101 is already booked for those dates."],
        [dining({ mock_payment: { result: "success" } }), [{ resource_type: "table", resource_id: 2 }], "Table 4 at Pirate Cove is already booked for that time."],
        [hotel({ mock_payment: { result: "success" } }), [], "This room or table is already booked for that time."],
    ];
    for (const [payload, busyResources, expectedMessage] of cases) {
        const fetchImpl = async (input, init = {}) => {
            const url = new URL(String(input));
            const method = (init.method ?? "GET").toUpperCase();
            if (url.pathname.endsWith("/rpc/get_unavailable_resources")) return jsonResponse(busyResources);
            if (url.pathname.endsWith("/reservation") && method === "POST") return jsonResponse({ code: "23P01", message: "constraint detail" }, 409);
            if (url.pathname.endsWith("/room")) return jsonResponse({ room_number: "101" });
            if (url.pathname.endsWith("/restaurant_table")) return jsonResponse({ table_number: "4", restaurant: { name: "Pirate Cove" } });
            return jsonResponse([]);
        };
        const result = await invoke(createReservationController, payload, {}, fetchImpl);
        assert.equal(result.statusCode, 409);
        assert.deepEqual(result.body, { message: expectedMessage });
    }
});

test("reservation pre-check conflicts use the H68 RPC to return named room and table messages", async () => {
    const cases = [
        [hotel({ mock_payment: { result: "success" } }), { reservation_type: "HOTEL", room_id: 1, check_in_date: "2999-12-10", check_out_date: "2999-12-12", status: "Confirmed" }, [{ resource_type: "room", resource_id: 1 }], "Room 101 is already booked for those dates."],
        [dining({ mock_payment: { result: "success" } }), { reservation_type: "RESTAURANT", table_id: 2, reservation_date: "2999-12-10", start_time: "18:00", end_time: "19:00", status: "Confirmed" }, [{ resource_type: "table", resource_id: 2 }], "Table 4 at Pirate Cove is already booked for that time."],
    ];
    for (const [payload, existingReservation, busyResources, expectedMessage] of cases) {
        const fetchImpl = async (input) => {
            const url = new URL(String(input));
            if (url.pathname.endsWith("/reservation")) return jsonResponse([existingReservation]);
            if (url.pathname.endsWith("/rpc/get_unavailable_resources")) return jsonResponse(busyResources);
            if (url.pathname.endsWith("/room")) return jsonResponse({ room_number: "101" });
            if (url.pathname.endsWith("/restaurant_table")) return jsonResponse({ table_number: "4", restaurant: { name: "Pirate Cove" } });
            return jsonResponse([]);
        };
        const result = await invoke(createReservationController, payload, {}, fetchImpl);
        assert.equal(result.statusCode, 409);
        assert.deepEqual(result.body, { message: expectedMessage });
    }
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
