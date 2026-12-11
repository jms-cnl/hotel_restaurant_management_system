import assert from "node:assert/strict";
import test from "node:test";
import { withRoomPrice } from "./helpers/room-price.mjs";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ createReservationController, updateReservationController }, { createCombinedBookingController }, { runWithRequest }] = await Promise.all([
    import("../dist/controllers/reservation.controller.js"),
    import("../dist/controllers/combined-booking.controller.js"),
    import("../dist/config/supabase.js"),
]);

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" },
});

const invoke = async (controller, body, params = {}) => {
    const req = { body, params, headers: { authorization: "Bearer request-token" }, auth: { user: { id: "customer-1" }, accessToken: "request-token" } };
    const res = {
        statusCode: 200,
        body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(value) { this.body = value; return this; },
    };
    const originalError = console.error;
    console.error = () => undefined;
    try { await new Promise((resolve) => runWithRequest(req, () => { controller(req, res).then(resolve); })); }
    finally { console.error = originalError; }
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
const combined = (hotelReservation = hotel(), restaurantReservation = dining()) => ({
    user_id: "customer-1", reservations: [hotelReservation, restaurantReservation],
});

const currentReservation = (type, isCombined = false, overrides = {}) => ({
    reservation_id: 12, user_id: "customer-1", reservation_type: type,
    room_id: type === "HOTEL" ? 1 : null, table_id: type === "RESTAURANT" ? 2 : null,
    check_in_date: type === "HOTEL" ? "2999-12-10" : null,
    check_out_date: type === "HOTEL" ? "2999-12-12" : null,
    reservation_date: type === "RESTAURANT" ? "2999-12-10" : null,
    start_time: type === "RESTAURANT" ? "18:00" : null,
    end_time: type === "RESTAURANT" ? "19:00" : null,
    status: "Pending", combined_booking_id: isCombined ? 70 : null, ...overrides,
});

const withDatabase = async (action, current = currentReservation("HOTEL")) => {
    const originalFetch = globalThis.fetch;
    let nextId = 100;
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1);
        const method = (init.method ?? "GET").toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        if (table === "reservation" && method === "GET") return jsonResponse(url.searchParams.get("select") === "*" ? current : []);
        if (table === "room" && method === "GET") return jsonResponse([{ hotel_id: 8 }]);
        if (table === "restaurant_table" && method === "GET") return jsonResponse([{ restaurant_id: 9 }]);
        if (table === "restaurant" && method === "GET") return jsonResponse([{ hotel_id: 8 }]);
        if (table === "create_combined_booking" && method === "POST") {
            return jsonResponse({ combined_booking_id: 70, user_id: "customer-1", status: "Pending", reservations: body.p_reservations.map((reservation) => ({ ...reservation, reservation_id: nextId++, user_id: "customer-1", status: "Pending", combined_booking_id: 70 })) });
        }
        if (table === "reservation" && method === "POST") return jsonResponse({ ...body, reservation_id: nextId++ }, 201);
        if (["reservation_status_history", "notification"].includes(table) && method === "POST") return new Response(null, { status: 201 });
        if (table === "reservation" && method === "PATCH") return jsonResponse({ ...current, ...body });
        throw new Error(`Unexpected database request: ${method} ${url}`);
    };
    globalThis.fetch = withRoomPrice(globalThis.fetch);
    try { return await action(); } finally { globalThis.fetch = originalFetch; }
};

const pastDate = "2000-01-01";
const pastDateCases = [
    ["room reservation create", () => invoke(createReservationController, hotel({ check_in_date: pastDate }))],
    ["table reservation create", () => invoke(createReservationController, dining({ reservation_date: pastDate }))],
    ["combined booking create", () => invoke(createCombinedBookingController, combined(hotel({ check_in_date: pastDate }), dining()))],
    ["room reservation update", () => withDatabase(() => invoke(updateReservationController, { check_in_date: pastDate }, { id: "12" }), currentReservation("HOTEL"))],
    ["table reservation update", () => withDatabase(() => invoke(updateReservationController, { reservation_date: pastDate }, { id: "12" }), currentReservation("RESTAURANT"))],
    ["combined booking child update", () => withDatabase(() => invoke(updateReservationController, { check_in_date: pastDate }, { id: "12" }), currentReservation("HOTEL", true))],
];

for (const [label, run] of pastDateCases) {
    test(`${label} rejects a past date with 400`, async () => {
        const response = await withDatabase(run);
        assert.equal(response.statusCode, 400);
    });
}

const invalidRangeCases = [
    ["room reservation create", () => invoke(createReservationController, hotel({ check_out_date: "2999-12-10" }))],
    ["room reservation create", () => invoke(createReservationController, hotel({ check_out_date: "2999-12-09" }))],
    ["table reservation create", () => invoke(createReservationController, dining({ end_time: "18:00" }))],
    ["table reservation create", () => invoke(createReservationController, dining({ end_time: "17:59" }))],
    ["combined booking create", () => invoke(createCombinedBookingController, combined(hotel({ check_out_date: "2999-12-10" }), dining()))],
    ["combined booking create", () => invoke(createCombinedBookingController, combined(hotel({ check_out_date: "2999-12-09" }), dining()))],
    ["room reservation update", () => withDatabase(() => invoke(updateReservationController, { check_out_date: "2999-12-10" }, { id: "12" }), currentReservation("HOTEL"))],
    ["room reservation update", () => withDatabase(() => invoke(updateReservationController, { check_out_date: "2999-12-09" }, { id: "12" }), currentReservation("HOTEL"))],
    ["table reservation update", () => withDatabase(() => invoke(updateReservationController, { end_time: "18:00" }, { id: "12" }), currentReservation("RESTAURANT"))],
    ["table reservation update", () => withDatabase(() => invoke(updateReservationController, { end_time: "17:59" }, { id: "12" }), currentReservation("RESTAURANT"))],
    ["combined booking child update", () => withDatabase(() => invoke(updateReservationController, { end_time: "18:00" }, { id: "12" }), currentReservation("RESTAURANT", true))],
    ["combined booking child update", () => withDatabase(() => invoke(updateReservationController, { end_time: "17:59" }, { id: "12" }), currentReservation("RESTAURANT", true))],
];

for (const [label, run] of invalidRangeCases) {
    test(`${label} rejects an end equal to its start with 400`, async () => {
        const response = await withDatabase(run);
        assert.equal(response.statusCode, 400);
    });
}

const manilaNowParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
}).formatToParts(new Date());
const manilaPart = (type) => manilaNowParts.find((part) => part.type === type)?.value ?? "00";
const minutesSinceMidnight = Number(manilaPart("hour")) * 60 + Number(manilaPart("minute"));
if (minutesSinceMidnight > 0) {
    const elapsedMinute = minutesSinceMidnight - 1;
    const todayInManila = `${manilaPart("year")}-${manilaPart("month")}-${manilaPart("day")}`;
    const earlierTime = `${String(Math.floor(elapsedMinute / 60)).padStart(2, "0")}:${String(elapsedMinute % 60).padStart(2, "0")}`;
    test("table reservation create rejects an elapsed start time today with 400", async () => {
        const response = await withDatabase(() => invoke(createReservationController, dining({ reservation_date: todayInManila, start_time: earlierTime, end_time: "23:59" })));
        assert.equal(response.statusCode, 400);
    });
    test("combined booking child update rejects an elapsed start time today with 400", async () => {
        const response = await withDatabase(() => invoke(updateReservationController, { reservation_date: todayInManila, start_time: earlierTime, end_time: "23:59" }, { id: "12" }), currentReservation("RESTAURANT", true));
        assert.equal(response.statusCode, 400);
    });
}

const validRangeCases = [
    ["room reservation create", () => invoke(createReservationController, hotel({ mock_payment: { result: "success" } }))],
    ["table reservation create", () => invoke(createReservationController, dining({ mock_payment: { result: "success" } }))],
    ["combined booking create", () => invoke(createCombinedBookingController, { ...combined(), mock_payment: { result: "success" } })],
    ["room reservation update", () => withDatabase(() => invoke(updateReservationController, { check_in_date: "2999-12-11", check_out_date: "2999-12-13" }, { id: "12" }), currentReservation("HOTEL"))],
    ["table reservation update", () => withDatabase(() => invoke(updateReservationController, { reservation_date: "2999-12-11", start_time: "19:00", end_time: "20:00" }, { id: "12" }), currentReservation("RESTAURANT"))],
    ["combined booking child update", () => withDatabase(() => invoke(updateReservationController, { check_in_date: "2999-12-11", check_out_date: "2999-12-13" }, { id: "12" }), currentReservation("HOTEL", true))],
];

for (const [label, run] of validRangeCases) {
    test(`${label} still accepts a valid future range`, async () => {
        const response = await withDatabase(run);
        assert.ok(response.statusCode === 200 || response.statusCode === 201);
    });
}

for (const [label, reservationDate] of [["before check-in", "2999-12-09"], ["after check-out", "2999-12-13"]]) {
    test(`combined booking rejects dining ${label} with a specific 400`, async () => {
        const response = await withDatabase(() => invoke(createCombinedBookingController, combined(
            hotel({ check_in_date: "2999-12-10", check_out_date: "2999-12-12" }),
            dining({ reservation_date: reservationDate }),
        )));
        assert.equal(response.statusCode, 400);
        assert.deepEqual(response.body, { message: "Dining date must be within the hotel stay" });
    });
}

test("combined booking accepts dining on a date inside the hotel stay", async () => {
    const response = await withDatabase(() => invoke(createCombinedBookingController, { ...combined(
        hotel({ check_in_date: "2999-12-10", check_out_date: "2999-12-12" }),
        dining({ reservation_date: "2999-12-11" }),
    ), mock_payment: { result: "success" } }));
    assert.equal(response.statusCode, 201);
});
