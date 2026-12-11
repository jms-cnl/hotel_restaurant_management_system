import assert from "node:assert/strict";
import test from "node:test";
import { manilaDate } from "./helpers/dates.mjs";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [reservationController, combinedController, pricing, { runWithRequest }] = await Promise.all([
    import("../dist/controllers/reservation.controller.js"),
    import("../dist/controllers/combined-booking.controller.js"),
    import("../dist/services/booking-pricing.js"),
    import("../dist/config/supabase.js"),
]);

const CHECK_IN = manilaDate(40);
const CHECK_OUT = manilaDate(43); // 3 nights
const DINING = manilaDate(41);
const RATE = 2499;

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

/** Fake Supabase: records every request; the room costs RATE a night; inserts echo back what was sent. */
const withDatabase = async (action, { current } = {}) => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1);
        const method = (init.method ?? "GET").toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ table, method, url, body });
        if (table === "room" && method === "GET" && url.searchParams.get("select") === "price_per_night") return jsonResponse([{ price_per_night: RATE }]);
        if (table === "room" && method === "GET") return jsonResponse([{ hotel_id: 8 }]);
        if (table === "restaurant_table" && method === "GET") return jsonResponse([{ restaurant_id: 9 }]);
        if (table === "restaurant" && method === "GET") return jsonResponse([{ hotel_id: 8 }]);
        if (table === "staff_restaurant_assignment" && method === "GET") return jsonResponse([{ restaurant_id: 9 }]);
        if (table === "user" && method === "GET") return new Response(JSON.stringify({ user_id: "customer-1", role: { role_name: "Customer" } }), { status: 200, headers: { "Content-Type": "application/vnd.pgrst.object+json" } });
        if (table === "reservation" && method === "GET" && url.searchParams.get("select") === "*") return jsonResponse(current ?? hotel({ reservation_id: 12, status: "Pending", combined_booking_id: null }));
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
const amountsOf = (row) => Object.fromEntries(["senior_pwd_discount", "subtotal_amount", "discount_amount", "total_amount", "amount_paid", "balance_due"].map((key) => [key, row?.[key]]));

test("H113 pricing: 3 nights x 2,499 with Senior/PWD gives the documented split", () => {
    assert.deepEqual(pricing.roomPricing(CHECK_IN, CHECK_OUT, 2499, true), { subtotal: 7497, discount: 1499.4, total: 5997.6, downPayment: 2998.8, balance: 2998.8 });
    assert.deepEqual(pricing.roomPricing(CHECK_IN, CHECK_OUT, 2499, false), { subtotal: 7497, discount: 0, total: 7497, downPayment: 3748.5, balance: 3748.5 });
});

test("H113 pricing: odd-centavo totals round the down payment half up and leave the rest as balance", () => {
    // 1 night x 1,999.99, Senior/PWD: discount 400.00, total 1,599.99, down 800.00 (799.995 half up), balance 799.99.
    assert.deepEqual(pricing.roomPricing(CHECK_IN, manilaDate(41), 1999.99, true), { subtotal: 1999.99, discount: 400, total: 1599.99, downPayment: 800, balance: 799.99 });
    // 1 night x 1,999.99, no discount: down 1,000.00 (999.995 half up), balance 999.99.
    assert.deepEqual(pricing.roomPricing(CHECK_IN, manilaDate(41), 1999.99, false), { subtotal: 1999.99, discount: 0, total: 1999.99, downPayment: 1000, balance: 999.99 });
    assert.equal(pricing.round2(2998.805), 2998.81);
    assert.equal(pricing.round2(1.005), 1.01);
});

test("H113 pricing: hotel and table rows store total, paid and balance", () => {
    const room = pricing.roomPricing(CHECK_IN, CHECK_OUT, 2499, true);
    assert.deepEqual(pricing.hotelBookingAmounts(room, true, true), { senior_pwd_discount: true, subtotal_amount: 7497, discount_amount: 1499.4, total_amount: 5997.6, amount_paid: 2998.8, balance_due: 2998.8 });
    assert.deepEqual(pricing.hotelBookingAmounts(room, true, false), { senior_pwd_discount: true, subtotal_amount: 7497, discount_amount: 1499.4, total_amount: 5997.6, amount_paid: 0, balance_due: 5997.6 });
    assert.deepEqual(pricing.tableBookingAmounts(true), { senior_pwd_discount: false, subtotal_amount: 500, discount_amount: 0, total_amount: 500, amount_paid: 500, balance_due: 0 });
    assert.deepEqual(pricing.tableBookingAmounts(false), { senior_pwd_discount: false, subtotal_amount: 500, discount_amount: 0, total_amount: 500, amount_paid: 0, balance_due: 500 });
    assert.equal(pricing.TABLE_DEPOSIT, 500);
});

test("H113 Customer hotel booking stores the Senior/PWD amounts with the 50% down payment paid", async () => {
    const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, hotel({ senior_pwd_discount: true, mock_payment: { result: "success" } })));
    assert.equal(result.statusCode, 201, JSON.stringify(result.body));
    assert.deepEqual(amountsOf(inserted(calls)), { senior_pwd_discount: true, subtotal_amount: 7497, discount_amount: 1499.4, total_amount: 5997.6, amount_paid: 2998.8, balance_due: 2998.8 });
    assert.deepEqual(amountsOf(result.body), amountsOf(inserted(calls)), "the new fields are returned to the frontend");
    const priceLookup = calls.find((call) => call.table === "room" && call.url.searchParams.get("select") === "price_per_night");
    assert.equal(priceLookup.url.searchParams.get("room_id"), "eq.7");
});

test("H113 hotel booking without the checkbox stores no discount", async () => {
    const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, hotel({ mock_payment: { result: "success" } })));
    assert.equal(result.statusCode, 201);
    assert.deepEqual(amountsOf(inserted(calls)), { senior_pwd_discount: false, subtotal_amount: 7497, discount_amount: 0, total_amount: 7497, amount_paid: 3748.5, balance_due: 3748.5 });
});

test("H113 Staff walk-in (unpaid) stores amount_paid 0 and the whole total as balance", async () => {
    for (const roleName of ["Staff", "Admin"]) {
        const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, hotel({ senior_pwd_discount: true }), {}, roleName));
        assert.equal(result.statusCode, 201, `${roleName}: ${JSON.stringify(result.body)}`);
        assert.deepEqual(amountsOf(inserted(calls)), { senior_pwd_discount: true, subtotal_amount: 7497, discount_amount: 1499.4, total_amount: 5997.6, amount_paid: 0, balance_due: 5997.6 });
    }
});

test("H113 restaurant booking stores the fixed 500 deposit and no discount", async () => {
    const paid = await withDatabase(() => invoke(reservationController.createReservationController, dining({ mock_payment: { result: "success" } })));
    assert.equal(paid.result.statusCode, 201);
    assert.deepEqual(amountsOf(inserted(paid.calls)), { senior_pwd_discount: false, subtotal_amount: 500, discount_amount: 0, total_amount: 500, amount_paid: 500, balance_due: 0 });
    assert.equal(paid.calls.some((call) => call.table === "room"), false, "no room price lookup for a table");
    const unpaid = await withDatabase(() => invoke(reservationController.createReservationController, dining({ senior_pwd_discount: false }), {}, "Admin"));
    assert.equal(unpaid.result.statusCode, 201);
    assert.deepEqual(amountsOf(inserted(unpaid.calls)), { senior_pwd_discount: false, subtotal_amount: 500, discount_amount: 0, total_amount: 500, amount_paid: 0, balance_due: 500 });
});

test("H113 senior_pwd_discount must be a boolean and only on a hotel reservation", async () => {
    for (const value of ["true", 1, null, {}]) {
        const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, hotel({ senior_pwd_discount: value, mock_payment: { result: "success" } })));
        assert.equal(result.statusCode, 400, `value ${JSON.stringify(value)}`);
        assert.deepEqual(result.body, { message: "senior_pwd_discount must be true or false" });
        assert.equal(inserted(calls), undefined);
    }
    const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, dining({ senior_pwd_discount: true, mock_payment: { result: "success" } })));
    assert.equal(result.statusCode, 400);
    assert.deepEqual(result.body, { message: "The Senior Citizen / PWD discount applies only to hotel room bookings" });
    assert.equal(inserted(calls), undefined);
});

test("H113 amounts from the client are refused on create", async () => {
    for (const field of ["subtotal_amount", "discount_amount", "total_amount", "amount_paid", "balance_due"]) {
        const { result, calls } = await withDatabase(() => invoke(reservationController.createReservationController, hotel({ [field]: 1, mock_payment: { result: "success" } })));
        assert.equal(result.statusCode, 400, field);
        assert.deepEqual(result.body, { error: "Booking amounts cannot be set directly" });
        assert.equal(inserted(calls), undefined);
    }
});

test("H113 updates may not change senior_pwd_discount or any amount field", async () => {
    for (const field of ["senior_pwd_discount", "subtotal_amount", "discount_amount", "total_amount", "amount_paid", "balance_due"]) {
        const { result, calls } = await withDatabase(() => invoke(reservationController.updateReservationController, { [field]: field === "senior_pwd_discount" ? true : 0 }, { id: "12" }, "Admin"));
        assert.equal(result.statusCode, 400, field);
        assert.deepEqual(result.body, { error: "Booking amounts and the Senior Citizen / PWD discount cannot be changed" });
        assert.equal(calls.some((call) => call.table === "reservation" && call.method === "PATCH"), false);
    }
    const allowed = await withDatabase(() => invoke(reservationController.updateReservationController, { special_request: "Late arrival" }, { id: "12" }, "Admin"));
    assert.equal(allowed.result.statusCode, 200);
});

test("H113 combined booking stores the room down payment and the table deposit on the RPC rows", async () => {
    const { result, calls } = await withDatabase(() => invoke(combinedController.createHotelRestaurantCombinedBookingController, {
        user_id: "customer-1",
        hotel_reservation: { room_id: 7, check_in_date: CHECK_IN, check_out_date: CHECK_OUT, senior_pwd_discount: true },
        restaurant_reservation: { table_id: 9, reservation_date: DINING, start_time: "18:00", end_time: "19:00" },
        mock_payment: { result: "success" },
    }));
    assert.equal(result.statusCode, 201, JSON.stringify(result.body));
    const rows = calls.find((call) => call.table === "create_combined_booking").body.p_reservations;
    const room = rows.find((row) => row.reservation_type === "HOTEL");
    const table = rows.find((row) => row.reservation_type === "RESTAURANT");
    assert.deepEqual(amountsOf(room), { senior_pwd_discount: true, subtotal_amount: 7497, discount_amount: 1499.4, total_amount: 5997.6, amount_paid: 2998.8, balance_due: 2998.8 });
    assert.deepEqual(amountsOf(table), { senior_pwd_discount: false, subtotal_amount: 500, discount_amount: 0, total_amount: 500, amount_paid: 500, balance_due: 0 });
    assert.equal(room.amount_paid + table.amount_paid, 3498.8, "due now = room down payment + table deposit");
    assert.deepEqual(amountsOf(result.body.reservations.find((row) => row.reservation_type === "HOTEL")), amountsOf(room), "the new fields are returned");
});

test("H113 Staff generic combined create (unpaid) stores amounts with nothing paid", async () => {
    const { result, calls } = await withDatabase(() => invoke(combinedController.createCombinedBookingController, {
        user_id: "customer-1",
        reservations: [hotel({ user_id: undefined }), dining({ user_id: undefined })],
    }, {}, "Staff"));
    assert.equal(result.statusCode, 201, JSON.stringify(result.body));
    const rows = calls.find((call) => call.table === "create_combined_booking").body.p_reservations;
    assert.deepEqual(amountsOf(rows.find((row) => row.reservation_type === "HOTEL")), { senior_pwd_discount: false, subtotal_amount: 7497, discount_amount: 0, total_amount: 7497, amount_paid: 0, balance_due: 7497 });
    assert.deepEqual(amountsOf(rows.find((row) => row.reservation_type === "RESTAURANT")), { senior_pwd_discount: false, subtotal_amount: 500, discount_amount: 0, total_amount: 500, amount_paid: 0, balance_due: 500 });
});

test("H113 combined create rejects a discount on the table, a non-boolean flag and client amounts", async () => {
    const cases = [
        [{ reservations: [hotel(), dining({ senior_pwd_discount: true })] }, 400, { message: "The Senior Citizen / PWD discount applies only to hotel room bookings" }],
        [{ reservations: [hotel({ senior_pwd_discount: "yes" }), dining()] }, 400, { message: "senior_pwd_discount must be true or false" }],
        [{ reservations: [hotel({ total_amount: 1 }), dining()] }, 400, { error: "Booking amounts cannot be set directly" }],
    ];
    for (const [body, status, expected] of cases) {
        const { result, calls } = await withDatabase(() => invoke(combinedController.createCombinedBookingController, { user_id: "customer-1", mock_payment: { result: "success" }, ...body }));
        assert.equal(result.statusCode, status, JSON.stringify(body));
        assert.deepEqual(result.body, expected);
        assert.equal(calls.some((call) => call.table === "create_combined_booking"), false);
    }
});
