import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { manilaDate } from "./helpers/dates.mjs";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [reservationController, combinedController, notifications, checkTimes, { runWithRequest }] = await Promise.all([
    import("../dist/controllers/reservation.controller.js"),
    import("../dist/controllers/combined-booking.controller.js"),
    import("../dist/services/notification.service.js"),
    import("../dist/constants/check-times.js"),
    import("../dist/config/supabase.js"),
]);

const CHECK_IN = manilaDate(40);
const CHECK_OUT = manilaDate(42);
const DINING = manilaDate(41);

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" },
});

const hotel = (overrides = {}) => ({ user_id: "customer-1", reservation_type: "HOTEL", room_id: 7, table_id: null, check_in_date: CHECK_IN, check_out_date: CHECK_OUT, ...overrides });
const dining = (overrides = {}) => ({ user_id: "customer-1", reservation_type: "RESTAURANT", room_id: null, table_id: 9, reservation_date: DINING, start_time: "18:00", end_time: "19:00", ...overrides });

const invoke = async (controller, body = {}, params = {}, roleName = "Customer") => {
    const userId = roleName === "Customer" ? "customer-1" : `${roleName.toLowerCase()}-1`;
    const req = { body, params, query: {}, headers: { authorization: "Bearer request-token" }, auth: { user: { id: userId }, accessToken: "request-token", roleName } };
    const res = { statusCode: 200, body: undefined, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
    const originalError = console.error;
    console.error = () => undefined;
    try { await new Promise((resolve) => runWithRequest(req, () => { controller(req, res).then(resolve); })); }
    finally { console.error = originalError; }
    return res;
};

const withDatabase = async (action, { current } = {}) => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1);
        const method = (init.method ?? "GET").toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ table, method, url, body });
        if (table === "room" && method === "GET" && url.searchParams.get("select") === "price_per_night") return jsonResponse([{ price_per_night: 2000 }]);
        if (table === "room" && method === "GET") return jsonResponse([{ hotel_id: 8 }]);
        if (table === "restaurant_table" && method === "GET") return jsonResponse([{ restaurant_id: 9 }]);
        if (table === "restaurant" && method === "GET") return jsonResponse([{ hotel_id: 8 }]);
        if (table === "staff_restaurant_assignment" && method === "GET") return jsonResponse([{ restaurant_id: 9 }]);
        if (table === "user" && method === "GET") return new Response(JSON.stringify({ user_id: "customer-1", role: { role_name: "Customer" } }), { status: 200, headers: { "Content-Type": "application/vnd.pgrst.object+json" } });
        if (table === "reservation" && method === "GET" && url.searchParams.get("select") === "*") return jsonResponse(current ?? hotel({ reservation_id: 12, status: "Pending", combined_booking_id: null, check_in_time: "14:00:00", check_out_time: "12:00:00" }));
        if (table === "reservation" && method === "GET") return jsonResponse([]);
        if (table === "reservation" && method === "POST") return jsonResponse({ ...body, reservation_id: 12, status: "Pending" }, 201);
        if (table === "reservation" && method === "PATCH") return jsonResponse({ ...body, reservation_id: 12 });
        if (table === "create_combined_booking" && method === "POST") {
            return jsonResponse({ combined_booking_id: 77, user_id: "customer-1", status: "Pending", reservations: body.p_reservations.map((child, index) => ({ ...child, reservation_id: index + 1, user_id: "customer-1", combined_booking_id: 77, status: "Pending" })) });
        }
        if (["notification", "reservation_status_history"].includes(table) && method === "POST") return new Response(null, { status: 201 });
        throw new Error(`Unexpected database request: ${method} ${url}`);
    };
    try { return { result: await action(), calls }; }
    finally { globalThis.fetch = originalFetch; }
};

const inserted = (calls) => calls.find((call) => call.table === "reservation" && call.method === "POST")?.body;
const patched = (calls) => calls.find((call) => call.table === "reservation" && call.method === "PATCH")?.body;
const rpcRows = (calls) => calls.find((call) => call.table === "create_combined_booking")?.body.p_reservations;
const paid = { mock_payment: { result: "success" } };

test("H119 standard times are one shared constant: 14:00 in, 12:00 out", () => {
    assert.equal(checkTimes.STANDARD_CHECK_IN_TIME, "14:00");
    assert.equal(checkTimes.STANDARD_CHECK_OUT_TIME, "12:00");
});

test("H119 hotel booking without times stores the standard 14:00 / 12:00", async () => {
    for (const roleName of ["Customer", "Staff"]) {
        const body = roleName === "Customer" ? hotel(paid) : hotel();
        const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, body, {}, roleName));
        assert.equal(result.statusCode, 201, JSON.stringify(result.body));
        assert.equal(inserted(calls).check_in_time, "14:00");
        assert.equal(inserted(calls).check_out_time, "12:00");
    }
});

test("H119 hotel booking keeps the given times (HH:MM or HH:MM:SS)", async () => {
    const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, hotel({ ...paid, check_in_time: "15:30", check_out_time: "10:00:00" })));
    assert.equal(result.statusCode, 201, JSON.stringify(result.body));
    assert.equal(inserted(calls).check_in_time, "15:30");
    assert.equal(inserted(calls).check_out_time, "10:00:00");
});

test("H119 an invalid time is a 400 and nothing is stored", async () => {
    for (const times of [{ check_in_time: "25:00" }, { check_out_time: "12:60" }, { check_in_time: "2pm" }, { check_out_time: 12 }, { check_in_time: "14:00:61" }]) {
        const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, hotel({ ...paid, ...times })));
        assert.equal(result.statusCode, 400, JSON.stringify(times));
        assert.deepEqual(result.body, { message: "Check-in or check-out time is invalid" });
        assert.equal(inserted(calls), undefined);
    }
});

test("H119 a time in that has passed today is a 400", async () => {
    const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, hotel({ ...paid, check_in_date: manilaDate(0), check_out_date: manilaDate(1), check_in_time: "00:00" })));
    assert.equal(result.statusCode, 400);
    assert.deepEqual(result.body, { message: "Reservation must start in the future" });
    assert.equal(inserted(calls), undefined);
    const later = await withDatabase(() => invoke(reservationController.createReservationController, hotel({ ...paid, check_in_date: manilaDate(1), check_out_date: manilaDate(2), check_in_time: "00:00" })));
    assert.equal(later.result.statusCode, 201, "a future date may use any time");
});

test("H119 a restaurant booking with a time in or time out is a 400", async () => {
    for (const times of [{ check_in_time: "14:00" }, { check_out_time: "12:00" }]) {
        const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, dining({ ...paid, ...times })));
        assert.equal(result.statusCode, 400, JSON.stringify(times));
        assert.deepEqual(result.body, { message: "Check-in and check-out times apply only to hotel room bookings" });
        assert.equal(inserted(calls), undefined);
    }
    const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, dining(paid)));
    assert.equal(result.statusCode, 201);
    assert.equal(inserted(calls).check_in_time, undefined, "no time columns on a table row");
});

test("H119 combined booking passes the hotel times and null on the restaurant child", async () => {
    const given = await withDatabase(() => invoke(combinedController.createHotelRestaurantCombinedBookingController, {
        user_id: "customer-1", ...paid,
        hotel_reservation: { room_id: 7, check_in_date: CHECK_IN, check_out_date: CHECK_OUT, check_in_time: "16:00", check_out_time: "11:00" },
        restaurant_reservation: { table_id: 9, reservation_date: DINING, start_time: "18:00", end_time: "19:00" },
    }));
    assert.equal(given.result.statusCode, 201, JSON.stringify(given.result.body));
    const rows = rpcRows(given.calls);
    const room = rows.find((row) => row.reservation_type === "HOTEL");
    const table = rows.find((row) => row.reservation_type === "RESTAURANT");
    assert.equal(room.check_in_time, "16:00");
    assert.equal(room.check_out_time, "11:00");
    assert.equal(table.check_in_time, null);
    assert.equal(table.check_out_time, null);

    const omitted = await withDatabase(() => invoke(combinedController.createCombinedBookingController, { user_id: "customer-1", reservations: [hotel({ user_id: undefined }), dining({ user_id: undefined })] }, {}, "Staff"));
    assert.equal(omitted.result.statusCode, 201, JSON.stringify(omitted.result.body));
    const defaultRoom = rpcRows(omitted.calls).find((row) => row.reservation_type === "HOTEL");
    assert.equal(defaultRoom.check_in_time, "14:00");
    assert.equal(defaultRoom.check_out_time, "12:00");
});

test("H119 combined booking rejects an invalid hotel time and a time on the table", async () => {
    const cases = [
        [[hotel({ check_out_time: "noon" }), dining()], "Check-in or check-out time is invalid"],
        [[hotel(), dining({ check_in_time: "14:00" })], "Check-in and check-out times apply only to hotel room bookings"],
    ];
    for (const [reservations, message] of cases) {
        const { result, calls } = await withDatabase(() => invoke(combinedController.createCombinedBookingController, { user_id: "customer-1", ...paid, reservations }));
        assert.equal(result.statusCode, 400, message);
        assert.deepEqual(result.body, { message });
        assert.equal(rpcRows(calls), undefined);
    }
});

test("H119 the reservation update endpoint validates the times the same way", async () => {
    const bad = await withDatabase(() => invoke(reservationController.updateReservationController, { check_in_time: "24:00" }, { id: "12" }, "Admin"));
    assert.equal(bad.result.statusCode, 400);
    assert.deepEqual(bad.result.body, { message: "Check-in or check-out time is invalid" });
    assert.equal(patched(bad.calls), undefined);

    const ok = await withDatabase(() => invoke(reservationController.updateReservationController, { check_in_time: "17:00", check_out_time: "11:30" }, { id: "12" }, "Admin"));
    assert.equal(ok.result.statusCode, 200, JSON.stringify(ok.result.body));
    assert.equal(patched(ok.calls).check_in_time, "17:00");
    assert.equal(patched(ok.calls).check_out_time, "11:30");

    const table = await withDatabase(() => invoke(reservationController.updateReservationController, { check_in_time: "14:00" }, { id: "12" }, "Admin"),
        { current: dining({ reservation_id: 12, status: "Pending", combined_booking_id: null }) });
    assert.equal(table.result.statusCode, 400);
    assert.deepEqual(table.result.body, { message: "Check-in and check-out times apply only to hotel room bookings" });
});

test("H119 notifications show the times beside the stay dates; null times show the dates only", () => {
    const stay = { reservation_type: "HOTEL", check_in_date: "2026-12-14", check_out_date: "2026-12-16", room: { room_number: "102" } };
    assert.equal(notifications.describeReservation({ ...stay, check_in_time: "14:00:00", check_out_time: "12:00:00" }), "Room 102 · 14 Dec 2026, 2:00 PM – 16 Dec 2026, 12:00 PM");
    assert.equal(notifications.describeReservation(stay), "Room 102 · 14–16 Dec 2026");
    const table = { reservation_type: "RESTAURANT", reservation_date: "2026-12-15", start_time: "18:00", end_time: "20:00", restaurant_table: { table_number: 3, restaurant: { name: "Sakura" } } };
    assert.equal(notifications.describeCombinedBooking(5, [{ ...stay, check_in_time: "15:00", check_out_time: "11:00" }, table]), "Combined booking #5 (Room 102 + Table 3 at Sakura, 14 Dec 2026, 3:00 PM – 16 Dec 2026, 11:00 AM)");
});

test("H119 migration adds nullable hotel-only times and passes them through create_combined_booking", async () => {
    const sql = await readFile(new URL("../migrations/20261211_h119_room_check_times.sql", import.meta.url), "utf8");
    const code = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
    assert.doesNotMatch(sql, /\r/);
    assert.match(sql, /^--[^\n]*\n--[^\n]*Supabase SQL Editor/i);
    assert.match(code, /^\s*begin\s*;/i);
    assert.match(code, /commit\s*;\s*$/i);
    assert.match(sql, /add\s+column\s+if\s+not\s+exists\s+check_in_time\s+time\s*,/i);
    assert.match(sql, /add\s+column\s+if\s+not\s+exists\s+check_out_time\s+time\s*;/i);
    assert.match(sql, /drop\s+constraint\s+if\s+exists\s+reservation_check_times_hotel_only[\s\S]*?add\s+constraint\s+reservation_check_times_hotel_only\s+check\s*\(\s*reservation_type\s*=\s*'HOTEL'\s+or\s+\(\s*check_in_time\s+is\s+null\s+and\s+check_out_time\s+is\s+null\s*\)/i);
    assert.match(sql, /create\s+or\s+replace\s+function\s+public\.create_combined_booking\(p_reservations jsonb, p_user_id uuid\)[\s\S]*?security\s+definer\s+set\s+search_path\s*=\s*pg_catalog,\s*public,\s*pg_temp/i);
    assert.match(sql, /balance_due,\s*check_in_time,\s*check_out_time\)\s*select/i);
    assert.match(sql, /r\.balance_due,\s*r\.check_in_time,\s*r\.check_out_time\s+from\s+jsonb_to_recordset/i);
    assert.match(sql, /balance_due\s+numeric,\s*check_in_time\s+time,\s*check_out_time\s+time\)/i);
    assert.match(sql, /revoke\s+all\s+on\s+function\s+public\.create_combined_booking\(jsonb, uuid\)\s+from\s+public,\s*anon/i);
    assert.match(sql, /grant\s+execute\s+on\s+function\s+public\.create_combined_booking\(jsonb, uuid\)\s+to\s+authenticated/i);
    assert.match(code, /column_name\s+in\s*\(\s*'check_in_time',\s*'check_out_time'\s*\)/i);
    assert.match(code, /conname\s*=\s*'reservation_check_times_hotel_only'/i);
    assert.match(sql, /--\s*ROLLBACK/);
});
