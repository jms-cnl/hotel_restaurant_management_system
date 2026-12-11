import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ default: reportRouter }, controller, auth, analytics] = await Promise.all([
    import("../dist/routes/report.routes.js"),
    import("../dist/controllers/report.controller.js"),
    import("../dist/middleware/auth.middleware.js"),
    import("../dist/services/analytics.service.js"),
]);

const NOW = new Date("2026-12-11T04:00:00.000Z"); // 2026-12-11 12:00 in Manila
const pii = { user_id: "private-user-id", customer_id: "private-user-id", first_name: "PRIVATE_GUEST", last_name: "PRIVATE_LAST", email: "private@example.invalid", phone_number: "09990000000", message: "PRIVATE MESSAGE TEXT", subject: "PRIVATE SUBJECT" };

const reservations = [
    { reservation_id: 1, ...pii, reservation_type: "HOTEL", status: "Confirmed", payment_status: "paid", room_id: 1, combined_booking_id: 9, created_at: "2026-12-10T16:30:00.000Z", check_in_date: "2026-12-10", check_out_date: "2026-12-12", room: { price_per_night: 100 } },
    { reservation_id: 2, ...pii, reservation_type: "RESTAURANT", status: "Pending", payment_status: "unpaid", table_id: 4, combined_booking_id: 9, created_at: "2026-12-10T15:59:00.000Z", reservation_date: "2026-12-12" },
    { reservation_id: 3, ...pii, reservation_type: "HOTEL", status: "Cancelled", payment_status: "refunded", room_id: 2, combined_booking_id: null, created_at: "2026-12-05T02:00:00.000Z", check_in_date: "2026-12-20", check_out_date: "2026-12-23", room: { price_per_night: 50 } },
    { reservation_id: 4, ...pii, reservation_type: "HOTEL", status: "Completed", payment_status: "paid", room_id: 2, combined_booking_id: null, created_at: "2026-01-01T00:00:00.000Z", check_in_date: "2026-01-02", check_out_date: "2026-01-03", room: { price_per_night: 999 } },
];
const supportMessages = [
    { support_message_id: 1, ...pii, status: "open", created_at: "2026-12-10T16:30:00.000Z", updated_at: "2026-12-10T16:30:00.000Z" },
    { support_message_id: 2, ...pii, status: "resolved", created_at: "2026-12-09T00:00:00.000Z", updated_at: "2026-12-09T06:00:00.000Z" },
    { support_message_id: 3, ...pii, status: "resolved", created_at: "2026-12-08T00:00:00.000Z", updated_at: "2026-12-08T03:00:00.000Z" },
];
const users = [
    { ...pii, created_at: "2026-12-10T16:30:00.000Z", role: { role_name: "Customer" } },
    { ...pii, created_at: "2026-12-01T00:00:00.000Z", role: [{ role_name: "Staff" }] },
    { ...pii, created_at: "2026-12-02T00:00:00.000Z", role: { role_name: "Admin" } },
    { ...pii, created_at: "2025-01-01T00:00:00.000Z", role: { role_name: "Customer" } },
];
const rooms = [{ room_id: 1, hotel_id: 1 }, { room_id: 2, hotel_id: 1 }];

const response = (body) => new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", "Content-Range": `0-${Math.max(0, body.length - 1)}/${body.length}` },
});

const dbFetch = (data = {}) => {
    const tables = { reservation: reservations, support_message: supportMessages, user: users, room: rooms, ...data };
    const calls = [];
    const fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1);
        calls.push({ table, url, authorization: new Headers(init.headers).get("Authorization") });
        if (!tables[table]) throw new Error(`Unexpected ${url}`);
        let rows = [...tables[table]];
        for (const [key, value] of url.searchParams) {
            if (value.startsWith("eq.")) rows = rows.filter((row) => String(row[key]) === value.slice(3));
        }
        return response(rows);
    };
    return { fetch, calls };
};

const withFetch = async (db, callback) => {
    const oldFetch = globalThis.fetch;
    globalThis.fetch = db.fetch;
    try { return await callback(); } finally { globalThis.fetch = oldFetch; }
};

const request = (roleName = "Admin", query = {}) => ({
    body: {}, params: {}, query, headers: {},
    auth: { roleName, user: { id: "00000000-0000-4000-8000-000000000001" }, accessToken: "request-token" },
});

const invoke = async (handler, req) => {
    const res = {
        statusCode: 200, body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
        send() { return this; },
    };
    const previous = console.error;
    console.error = () => undefined;
    try { await handler(req, res, () => { res.nextCalled = true; }); } finally { console.error = previous; }
    return res;
};

const route = () => reportRouter.stack.find((layer) => layer.route?.path === "/analytics").route;
const range = { date_from: "2026-12-01", date_to: "2026-12-11" };
const getAnalytics = (query = range) => analytics.getAnalyticsReport(request("Admin"), analytics.parseAnalyticsRange(query, NOW), NOW);

test("analytics route authenticates (401 logged out) then allows Admin only (403 Staff and Customer)", async () => {
    const { stack } = route();
    assert.equal(stack[0].handle, auth.authenticate);
    const loggedOut = await invoke(stack[0].handle, { headers: {}, query: {}, body: {}, params: {} });
    assert.equal(loggedOut.statusCode, 401);
    for (const role of ["Staff", "Customer"]) {
        const res = await invoke(stack[1].handle, request(role));
        assert.equal(res.statusCode, 403);
        assert.equal(res.nextCalled, undefined);
    }
    const admin = await invoke(stack[1].handle, request("Admin"));
    assert.equal(admin.nextCalled, true);
    assert.equal(stack.at(-1).handle, controller.getAnalyticsReportController);
});

test("bad, reversed and over-range dates return 400 with a safe message", async () => {
    for (const query of [
        { date_from: "2026-13-01" },
        { date_to: "12/11/2026" },
        { date_from: "2026-02-30", date_to: "2026-03-01" },
        { date_from: "2026-12-11", date_to: "2026-12-01" },
        { date_from: "2025-12-10", date_to: "2026-12-11" },
    ]) {
        const res = await withFetch(dbFetch(), () => invoke(controller.getAnalyticsReportController, request("Admin", query)));
        assert.equal(res.statusCode, 400, JSON.stringify(query));
        assert.match(res.body.message, /^date_(from|to)|range/);
    }
    assert.deepEqual(analytics.parseAnalyticsRange({ date_from: "2025-12-11", date_to: "2026-12-11" }, NOW), { dateFrom: "2025-12-11", dateTo: "2026-12-11", days: 366 });
});

test("default range is the last 30 Manila days ending today", () => {
    assert.deepEqual(analytics.parseAnalyticsRange({}, new Date("2026-12-10T16:30:00.000Z")), { dateFrom: "2026-11-12", dateTo: "2026-12-11", days: 30 });
    assert.deepEqual(analytics.parseAnalyticsRange({}, new Date("2026-12-10T15:59:00.000Z")).dateTo, "2026-12-10");
});

test("per-day series are zero-filled for every day and bucket by Manila calendar date", async () => {
    const result = await withFetch(dbFetch(), getAnalytics);
    assert.deepEqual(result.range, range);
    for (const series of [result.reservations.perDay, result.revenue.perDay, result.occupancy.perDay, result.support.perDay, result.accounts.perDay]) {
        assert.deepEqual(series.map((entry) => entry.date), Array.from({ length: 11 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`));
    }
    const day = (series, date) => series.find((entry) => entry.date === date);
    assert.deepEqual(day(result.reservations.perDay, "2026-12-11"), { date: "2026-12-11", hotel: 1, restaurant: 0 });
    assert.deepEqual(day(result.reservations.perDay, "2026-12-10"), { date: "2026-12-10", hotel: 0, restaurant: 1 });
    assert.deepEqual(day(result.reservations.perDay, "2026-12-03"), { date: "2026-12-03", hotel: 0, restaurant: 0 });
    assert.deepEqual(day(result.accounts.perDay, "2026-12-11"), { date: "2026-12-11", created: 1 });
    assert.deepEqual(day(result.support.perDay, "2026-12-11"), { date: "2026-12-11", created: 1, resolved: 0 });
    assert.deepEqual(day(result.revenue.perDay, "2026-12-11"), { date: "2026-12-11", paid: 200 });
});

test("status, type, revenue, occupancy, support and role counts", async () => {
    const result = await withFetch(dbFetch(), getAnalytics);
    assert.equal(result.reservations.total, 3);
    assert.deepEqual(result.reservations.byStatus, { Pending: 1, Confirmed: 1, Rejected: 0, Cancelled: 1, Completed: 0 });
    assert.deepEqual(result.reservations.byType, { HOTEL: 2, RESTAURANT: 1 });
    assert.equal(result.reservations.combined, 1);
    assert.equal(result.revenue.paid, 200);
    assert.equal(result.revenue.refunded, 150);
    assert.equal(result.occupancy.totalRooms, 2);
    assert.equal(result.occupancy.occupiedRooms, 1);
    assert.equal(result.occupancy.occupancyRate, 0.5);
    assert.deepEqual(result.occupancy.perDay.filter((entry) => entry.occupied).map((entry) => entry.date), ["2026-12-10", "2026-12-11"]);
    assert.equal(result.support.total, 3);
    assert.deepEqual(result.support.byStatus, { open: 1, resolved: 2 });
    assert.equal(result.support.avgResolutionHours, 4.5);
    assert.deepEqual(result.accounts, { ...result.accounts, total: 3, byRole: { Admin: 1, Staff: 1, Customer: 1 } });
});

test("avgResolutionHours is null when nothing in range is resolved", async () => {
    const result = await withFetch(dbFetch({ support_message: [supportMessages[0]] }), getAnalytics);
    assert.equal(result.support.avgResolutionHours, null);
    assert.deepEqual(result.support.byStatus, { open: 1, resolved: 0 });
});

test("analytics uses the request-scoped client and returns only aggregate keys", async () => {
    const db = dbFetch();
    const res = await withFetch(db, () => invoke(controller.getAnalyticsReportController, request("Admin", range)));
    assert.equal(res.statusCode, 200);
    assert.ok(db.calls.length > 0);
    assert.ok(db.calls.every((call) => call.authorization === "Bearer request-token"));
    const allowed = new Set(["range", "date_from", "date_to", "reservations", "total", "byStatus", "byType", "combined", "perDay", "date", "hotel", "restaurant",
        "Pending", "Confirmed", "Rejected", "Cancelled", "Completed", "HOTEL", "RESTAURANT", "revenue", "paid", "refunded", "occupancy", "totalRooms", "occupiedRooms",
        "availableRooms", "occupancyRate", "occupied", "support", "open", "resolved", "created", "avgResolutionHours", "accounts", "byRole", "Admin", "Staff", "Customer"]);
    const visit = (value, path) => {
        if (Array.isArray(value)) return value.forEach((item, index) => visit(item, `${path}[${index}]`));
        if (value && typeof value === "object") {
            for (const [key, child] of Object.entries(value)) {
                assert.ok(allowed.has(key), `unexpected key ${path}.${key}`);
                visit(child, `${path}.${key}`);
            }
        }
    };
    visit(res.body, "body");
});

test("paid and refunded table bookings count the TABLE_DEPOSIT; /reports/revenue is unchanged", async () => {
    assert.equal(analytics.TABLE_DEPOSIT, 500);
    const tables = [
        { reservation_id: 5, ...pii, reservation_type: "RESTAURANT", status: "Confirmed", payment_status: "paid", table_id: 4, combined_booking_id: null, created_at: "2026-12-03T01:00:00.000Z", reservation_date: "2026-12-04" },
        { reservation_id: 6, ...pii, reservation_type: "RESTAURANT", status: "Cancelled", payment_status: "refunded", table_id: 4, combined_booking_id: null, created_at: "2026-12-04T01:00:00.000Z", reservation_date: "2026-12-05" },
    ];
    const db = dbFetch({ reservation: [...reservations, ...tables] });
    const result = await withFetch(db, getAnalytics);
    assert.equal(result.revenue.paid, 200 + 500);
    assert.equal(result.revenue.refunded, 150 + 500);
    assert.deepEqual(result.revenue.perDay.find((entry) => entry.date === "2026-12-03"), { date: "2026-12-03", paid: 500 });
    assert.deepEqual(result.revenue.perDay.find((entry) => entry.date === "2026-12-04"), { date: "2026-12-04", paid: 0 });
    const revenue = await withFetch(db, () => invoke(controller.getRevenueReportController, request("Admin")));
    assert.equal(revenue.statusCode, 200);
    assert.equal(revenue.body.restaurantRevenue, 0);
    assert.equal(revenue.body.totalRevenue, revenue.body.hotelRevenue);
});

test("H113 analytics and /reports/revenue use total_amount when set, else the legacy price x nights or deposit", async () => {
    const stored = [
        // 3 nights x 2,499 with the Senior/PWD discount: total 5,997.60 (legacy rule would give 7,497).
        { reservation_id: 7, ...pii, reservation_type: "HOTEL", status: "Confirmed", payment_status: "paid", room_id: 1, combined_booking_id: null, created_at: "2026-12-06T01:00:00.000Z", check_in_date: "2026-12-20", check_out_date: "2026-12-23", room: { price_per_night: 2499 }, total_amount: "5997.60" },
        { reservation_id: 8, ...pii, reservation_type: "RESTAURANT", status: "Confirmed", payment_status: "paid", table_id: 4, combined_booking_id: null, created_at: "2026-12-06T02:00:00.000Z", reservation_date: "2026-12-20", total_amount: 500 },
        // Legacy row (NULL amounts) keeps the old rule: 100 x 2 nights.
        { reservation_id: 9, ...pii, reservation_type: "HOTEL", status: "Confirmed", payment_status: "paid", room_id: 2, combined_booking_id: null, created_at: "2026-12-07T01:00:00.000Z", check_in_date: "2026-12-24", check_out_date: "2026-12-26", room: { price_per_night: 100 }, total_amount: null },
    ];
    const db = dbFetch({ reservation: stored });
    const result = await withFetch(db, getAnalytics);
    assert.equal(result.revenue.paid, 5997.6 + 500 + 200);
    assert.deepEqual(result.revenue.perDay.find((entry) => entry.date === "2026-12-06"), { date: "2026-12-06", paid: 6497.6 });
    const revenue = await withFetch(db, () => invoke(controller.getRevenueReportController, request("Admin")));
    assert.equal(revenue.statusCode, 200);
    assert.equal(revenue.body.hotelRevenue, 5997.6 + 200);
    assert.equal(revenue.body.restaurantRevenue, 500);
    assert.equal(revenue.body.totalRevenue, 5997.6 + 200 + 500);
});
