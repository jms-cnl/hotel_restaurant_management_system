import assert from "node:assert/strict";
import test from "node:test";
import { manilaDate } from "./helpers/dates.mjs";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const { createReservationNotification, formatNotificationDateRange, formatNotificationTimeRange } = await import("../dist/services/notification.service.js");
const { runWithRequest } = await import("../dist/config/supabase.js");

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// Expected text is built from the fixture dates, which move with today's Manila date.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const parts = (iso) => { const [year, month, day] = iso.split("-"); return { year, month: MONTHS[Number(month) - 1], day: String(Number(day)) }; };
const oneDate = (iso) => { const p = parts(iso); return `${p.day} ${p.month} ${p.year}`; };
const range = (start, end) => {
    const a = parts(start); const b = parts(end);
    if (a.year !== b.year) return `${oneDate(start)} – ${oneDate(end)}`;
    if (a.month !== b.month) return `${a.day} ${a.month} – ${b.day} ${b.month} ${b.year}`;
    return `${a.day}–${b.day} ${b.month} ${b.year}`;
};

const checkIn = manilaDate(7);
const checkOut = manilaDate(8);
const hotelPart = { reservation_type: "HOTEL", check_in_date: checkIn, check_out_date: checkOut, reservation_date: null, start_time: null, end_time: null, room: { room_number: "102" }, restaurant_table: null };
const diningPart = { reservation_type: "RESTAURANT", check_in_date: null, check_out_date: null, reservation_date: checkIn, start_time: "18:00:00", end_time: "20:00:00", room: null, restaurant_table: { table_number: "3", restaurant: { name: "Sakura Table" } } };

/** Runs one notification against a fake PostgREST; returns the reads and the inserted notification. */
const send = async (event, lookup) => {
    const originalFetch = globalThis.fetch;
    const originalError = console.error;
    const reads = [];
    let inserted;
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const method = (init.method ?? "GET").toUpperCase();
        if (url.pathname.endsWith("/notification") && method === "POST") { inserted = JSON.parse(String(init.body)); return new Response(null, { status: 201 }); }
        if (url.pathname.endsWith("/reservation") && method === "GET") { reads.push(url); return lookup(url); }
        return jsonResponse([]);
    };
    console.error = () => undefined;
    try {
        await new Promise((resolve, reject) => runWithRequest({ auth: { user: { id: "staff-1" }, accessToken: "request-token" } }, () => createReservationNotification(event).then(resolve, reject)));
    } finally {
        globalThis.fetch = originalFetch;
        console.error = originalError;
    }
    return { reads, inserted };
};

const hotelRange = range(checkIn, checkOut);
const roomEvents = [
    ["RESERVATION_CREATED", "Reservation created", "is pending confirmation"],
    ["RESERVATION_CONFIRMED", "Reservation confirmed", "has been confirmed"],
    ["RESERVATION_REJECTED", "Reservation rejected", "has been rejected"],
    ["RESERVATION_CANCELLED", "Reservation cancelled", "has been cancelled"],
    ["RESERVATION_COMPLETED", "Reservation completed", "has been completed"],
];

for (const [type, title, phrase] of roomEvents) {
    test(`${type}: a room notification names the room and the stay`, async () => {
        const { reads, inserted } = await send({ userId: "customer-1", reservationId: 41, type }, () => jsonResponse(hotelPart));
        assert.equal(reads.length, 1, "one read with the request-scoped client");
        assert.equal(reads[0].searchParams.get("reservation_id"), "eq.41");
        assert.match(reads[0].searchParams.get("select"), /room\(room_number\)/);
        assert.equal(inserted.title, title, "titles stay the same");
        assert.equal(inserted.message, `Room 102 · ${hotelRange} ${phrase}.`);
        assert.equal(inserted.reservation_id, 41);
        assert.equal(inserted.type, type);
    });
}

test("RESERVATION_CREATED: a table notification names the table, restaurant, date and time", async () => {
    const { inserted } = await send({ userId: "customer-1", reservationId: 42, type: "RESERVATION_CREATED" }, () => jsonResponse(diningPart));
    assert.equal(inserted.message, `Table 3 at Sakura Table · ${oneDate(checkIn)}, 6:00–8:00 PM is pending confirmation.`);
});

test("RESERVATION_CONFIRMED: a table notification across noon shows both periods", async () => {
    const { inserted } = await send({ userId: "customer-1", reservationId: 42, type: "RESERVATION_CONFIRMED" }, () => jsonResponse({ ...diningPart, start_time: "11:30:00", end_time: "13:00:00" }));
    assert.equal(inserted.message, `Table 3 at Sakura Table · ${oneDate(checkIn)}, 11:30 AM–1:00 PM has been confirmed.`);
});

const combinedEvents = [
    ["RESERVATION_CREATED", "Combined booking created", "is pending confirmation"],
    ["RESERVATION_CONFIRMED", "Combined booking confirmed", "has been confirmed"],
    ["RESERVATION_REJECTED", "Combined booking rejected", "has been rejected"],
    ["RESERVATION_CANCELLED", "Combined booking cancelled", "has been cancelled"],
    ["RESERVATION_COMPLETED", "Combined booking completed", "has been completed"],
];

for (const [type, title, phrase] of combinedEvents) {
    test(`${type}: a combined booking notification names the room, table and stay`, async () => {
        const { reads, inserted } = await send({ userId: "customer-1", reservationId: 41, type, combinedBookingId: 12 }, () => jsonResponse([diningPart, hotelPart]));
        assert.equal(reads.length, 1);
        assert.equal(reads[0].searchParams.get("combined_booking_id"), "eq.12");
        assert.equal(inserted.title, title);
        assert.equal(inserted.message, `Combined booking #12 (Room 102 + Table 3 at Sakura Table, ${hotelRange}) ${phrase}.`);
    });
}

test("booking details already in hand are used without a read", async () => {
    const { reads, inserted } = await send({ userId: "customer-1", reservationId: 41, type: "RESERVATION_CONFIRMED", booking: [hotelPart] }, () => { throw new Error("should not read"); });
    assert.equal(reads.length, 0);
    assert.equal(inserted.message, `Room 102 · ${hotelRange} has been confirmed.`);
});

test("a failed lookup falls back to the previous wording and still notifies", async () => {
    const { inserted } = await send({ userId: "customer-1", reservationId: 41, type: "RESERVATION_CONFIRMED" }, () => jsonResponse({ code: "42501", message: "denied" }, 403));
    assert.equal(inserted.title, "Reservation confirmed");
    assert.equal(inserted.message, "Your reservation has been confirmed.");
});

test("missing room details fall back to the previous combined wording", async () => {
    const { inserted } = await send({ userId: "customer-1", reservationId: 41, type: "RESERVATION_CANCELLED", combinedBookingId: 12 }, () => jsonResponse([diningPart]));
    assert.equal(inserted.message, "Your combined booking #12 has been cancelled.");
});

test("date and time ranges cover month and year boundaries", () => {
    assert.equal(formatNotificationDateRange(manilaDate(0), manilaDate(0)), oneDate(manilaDate(0)));
    const start = manilaDate(3);
    const later = manilaDate(40);
    assert.equal(formatNotificationDateRange(start, later), range(start, later));
    assert.equal(formatNotificationDateRange(start, manilaDate(400)), `${oneDate(start)} – ${oneDate(manilaDate(400))}`);
    assert.equal(formatNotificationTimeRange("00:15:00", "09:00:00"), "12:15–9:00 AM");
    assert.equal(formatNotificationTimeRange("12:00", null), "12:00 PM");
});
