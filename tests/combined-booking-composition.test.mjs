import assert from "node:assert/strict";
import test from "node:test";
import { withRoomPrice } from "./helpers/room-price.mjs";
import { manilaDate } from "./helpers/dates.mjs";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ createCombinedBookingController, createHotelRestaurantCombinedBookingController, deleteCombinedBookingController, updateCombinedBookingController }, reservationControllers, { runWithRequest }, { requireSelfPayload }] = await Promise.all([
    import("../dist/controllers/combined-booking.controller.js"),
    import("../dist/controllers/reservation.controller.js"),
    import("../dist/config/supabase.js"),
    import("../dist/middleware/auth.middleware.js"),
]);

// A two-night stay a month out; dining is on the check-in day, inside the stay.
const CHECK_IN = manilaDate(30);
const CHECK_OUT = manilaDate(32);

const hotel = (roomId = 1) => ({
    reservation_type: "HOTEL",
    room_id: roomId,
    table_id: null,
    check_in_date: CHECK_IN,
    check_out_date: CHECK_OUT,
});

const restaurant = (tableId = 2) => ({
    reservation_type: "RESTAURANT",
    room_id: null,
    table_id: tableId,
    reservation_date: CHECK_IN,
    start_time: "18:00",
    end_time: "19:00",
});

const invoke = async (controller, body, params = {}, roleName = "Customer", userId = "customer-1") => {
    const req = { body, params, headers: { authorization: "Bearer request-token" }, auth: { user: { id: userId }, roleName, accessToken: "request-token" } };
    const response = {
        statusCode: 200,
        body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(value) { this.body = value; return this; },
        send() { this.sent = true; return this; },
    };
    const originalError = console.error;
    console.error = () => undefined;
    try {
        await new Promise((resolve) => runWithRequest(req, () => { controller(req, response).then(resolve); }));
    } finally {
        console.error = originalError;
    }
    return response;
};

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" },
});

const withSuccessfulDatabase = async (action, { roomHotelId = 8, restaurantHotelId = 8, rpcError = null, reservationInsertError = null, customerId = "customer-1", targetRole = "Customer", targetMissing = false, availabilityRows = [] } = {}) => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    let nextReservationId = 100;
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1);
        const method = (init.method ?? "GET").toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ table, url, method, body, headers: new Headers(init.headers) });
        if (method === "GET") {
            if (table === "reservation") return jsonResponse([]);
            if (table === "user") {
                const matchesTarget = !targetMissing && targetRole === "Customer" && url.searchParams.get("user_id") === `eq.${customerId}`;
                return matchesTarget
                    ? new Response(JSON.stringify({ user_id: customerId, role: { role_name: targetRole } }), { status: 200, headers: { "Content-Type": "application/vnd.pgrst.object+json" } })
                    : new Response(JSON.stringify({ code: "PGRST116", message: "No rows found" }), { status: 406, headers: { "Content-Type": "application/json" } });
            }
            if (table === "room") return url.searchParams.get("select") === "room_number" ? jsonResponse({ room_number: "101" }) : jsonResponse([{ hotel_id: roomHotelId }]);
            if (table === "restaurant_table") return url.searchParams.get("select")?.includes("table_number") ? jsonResponse({ table_number: "4", restaurant: { name: "Pirate Cove" } }) : jsonResponse([{ restaurant_id: 9 }]);
            if (table === "restaurant") return jsonResponse([{ hotel_id: restaurantHotelId }]);
            return jsonResponse([]);
        }

        if (table === "create_combined_booking") {
            if (rpcError) return jsonResponse(rpcError, rpcError.httpStatus ?? 400);
            const reservations = body.p_reservations.map((row) => ({
                ...row,
                reservation_id: nextReservationId++,
                user_id: body.p_user_id ?? "customer-1",
                status: "Pending",
                combined_booking_id: 77,
            }));
            return jsonResponse({ combined_booking_id: 77, user_id: body.p_user_id ?? "customer-1", status: "Pending", reservations });
        }
        if (table === "notification") {
            return new Response(null, { status: 201 });
        }
        if (table === "get_unavailable_resources") return jsonResponse(availabilityRows);
        if (table === "reservation" && method === "POST" && reservationInsertError) {
            return jsonResponse(reservationInsertError, reservationInsertError.httpStatus ?? 409);
        }
        if (table === "reservation" && body && typeof body === "object") {
            return jsonResponse({ ...body, reservation_id: nextReservationId++ }, 201);
        }
        return new Response(null, { status: 201 });
    };
    globalThis.fetch = withRoomPrice(globalThis.fetch);
    try {
        return await action(calls);
    } finally {
        globalThis.fetch = originalFetch;
    }
};

test("single reservation create maps 23P01 to a safe 409", async () => {
    await withSuccessfulDatabase(async () => {
        const response = await invoke(reservationControllers.createReservationController, {
            ...hotel(), user_id: "customer-1", mock_payment: { result: "success" },
        });
        assert.equal(response.statusCode, 409);
        assert.deepEqual(response.body, { message: "This room or table is already booked for that time." });
    }, { reservationInsertError: { code: "23P01", message: "constraint reservation_room_no_overlap violated", httpStatus: 409 } });
});

test("combined-booking RPC maps 23P01 to a safe 409", async () => {
    await withSuccessfulDatabase(async () => {
        const response = await invoke(createCombinedBookingController, { user_id: "customer-1", reservations: [hotel(), restaurant()], mock_payment: { result: "success" } });
        assert.equal(response.statusCode, 409);
        assert.deepEqual(response.body, { message: "This room or table is already booked for that time." });
    }, { rpcError: { code: "23P01", message: "constraint reservation_room_no_overlap violated", httpStatus: 409 } });
});

test("combined-booking 23P01 names the conflicting room or table when the availability RPC identifies it", async () => {
    for (const [availabilityRows, message] of [
        [[{ resource_type: "room", resource_id: 1 }], "Room 101 is already booked for those dates."],
        [[{ resource_type: "table", resource_id: 2 }], "Table 4 at Pirate Cove is already booked for that time."],
    ]) {
        await withSuccessfulDatabase(async () => {
            const response = await invoke(createCombinedBookingController, { user_id: "customer-1", reservations: [hotel(), restaurant()], mock_payment: { result: "success" } });
            assert.equal(response.statusCode, 409);
            assert.deepEqual(response.body, { message });
        }, { rpcError: { code: "23P01", message: "exclusion conflict", httpStatus: 409 }, availabilityRows });
    }
});

const invalidGenericPayloads = [
    ["zero children", []],
    ["one child", [hotel()]],
    ["three children", [hotel(), restaurant(), hotel(3)]],
    ["two HOTEL children", [hotel(), hotel(3)]],
    ["two RESTAURANT children", [restaurant(), restaurant(4)]],
];

for (const [label, reservations] of invalidGenericPayloads) {
    test(`generic combined booking rejects ${label} with 400 before database access`, async () => {
        const originalFetch = globalThis.fetch;
        let databaseCalled = false;
        globalThis.fetch = async () => { databaseCalled = true; throw new Error("Unexpected database call"); };
        try {
            const response = await invoke(createCombinedBookingController, { user_id: "customer-1", reservations });
            assert.equal(response.statusCode, 400);
            if (label === "one child") {
                assert.equal(response.body.message, "A combined booking must contain exactly one HOTEL and one RESTAURANT reservation");
            }
            assert.equal(databaseCalled, false);
        } finally {
            globalThis.fetch = originalFetch;
        }
    });
}

test("combined-booking RPC maps 22023 to a message-bearing 400", async () => {
    await withSuccessfulDatabase(async () => {
        const response = await invoke(createCombinedBookingController, { user_id: "customer-1", reservations: [hotel(), restaurant()], mock_payment: { result: "success" } });
        assert.equal(response.statusCode, 400);
        assert.deepEqual(response.body, { message: "Combined booking requires exactly 1 room and 1 table" });
    }, { rpcError: { code: "22023", message: "Combined booking requires exactly 1 room and 1 table", httpStatus: 400 } });
});

test("combined-booking RPC maps 42501 to 403", async () => {
    await withSuccessfulDatabase(async () => {
        const response = await invoke(createCombinedBookingController, { user_id: "customer-1", reservations: [hotel(), restaurant()], mock_payment: { result: "success" } });
        assert.equal(response.statusCode, 403);
        assert.deepEqual(response.body, { message: "Not authenticated" });
    }, { rpcError: { code: "42501", message: "Not authenticated", httpStatus: 403 } });
});

test("PUT /combined-bookings/:id rejects status changes without blocking other fields", async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const method = (init.method ?? "GET").toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url, method, body });
        if (url.pathname.endsWith("/rpc/change_combined_booking_status_with_history")) {
            return jsonResponse({ combined_booking: { combined_booking_id: 77, user_id: "customer-1", status: "Confirmed" }, reservations: [] });
        }
        return jsonResponse({ combined_booking_id: 77, user_id: body?.user_id ?? "customer-1", status: "Pending" });
    };
    globalThis.fetch = withRoomPrice(globalThis.fetch);

    try {
        const statusResponse = await invoke(updateCombinedBookingController, {
            status: "Confirmed",
            user_id: "customer-1",
        }, { id: "77" });

        assert.equal(statusResponse.statusCode, 400);
        assert.equal(calls.some((call) => call.method === "PATCH" || call.url.pathname.includes("change_combined_booking_status_with_history")), false);

        calls.length = 0;
        const otherFieldResponse = await invoke(updateCombinedBookingController, {
            user_id: "customer-1",
        }, { id: "77" });

        assert.equal(otherFieldResponse.statusCode, 200);
        assert.deepEqual(calls.filter((call) => call.method === "PATCH").map((call) => call.body), [{ user_id: "customer-1" }]);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("other combined-booking RPC errors return only a generic 500 message", async () => {
    await withSuccessfulDatabase(async () => {
        const response = await invoke(createCombinedBookingController, { user_id: "customer-1", reservations: [hotel(), restaurant()], mock_payment: { result: "success" } });
        assert.equal(response.statusCode, 500);
        assert.deepEqual(response.body, { message: "Failed to create combined booking" });
    }, { rpcError: { code: "XX", message: "Sensitive database error", httpStatus: 500 } });
});

test("generic combined booking accepts exactly one HOTEL and one RESTAURANT reservation", async () => {
    await withSuccessfulDatabase(async (calls) => {
        const response = await invoke(createCombinedBookingController, {
            user_id: "customer-1",
            reservations: [restaurant(), hotel()],
            mock_payment: { result: "success" },
        });

        assert.equal(response.statusCode, 201);
        assert.equal(response.body.reservations.length, 2);
        assert.deepEqual(response.body.reservations.map((row) => row.reservation_type).sort(), ["HOTEL", "RESTAURANT"]);
        const rpcCalls = calls.filter((call) => call.url.pathname.endsWith("/rpc/create_combined_booking"));
        assert.equal(rpcCalls.length, 1);
        assert.deepEqual(rpcCalls[0].body.p_reservations.map(({ payment_status, payment_reference, ...row }) => row), [
            { reservation_type: "RESTAURANT", room_id: null, table_id: 2, check_in_date: null, check_out_date: null, reservation_date: CHECK_IN, start_time: "18:00", end_time: "19:00", special_request: null, check_in_time: null, check_out_time: null,
                senior_pwd_discount: false, subtotal_amount: 500, discount_amount: 0, total_amount: 500, amount_paid: 500, balance_due: 0 },
            { reservation_type: "HOTEL", room_id: 1, table_id: null, check_in_date: CHECK_IN, check_out_date: CHECK_OUT, reservation_date: null, start_time: null, end_time: null, special_request: null, check_in_time: "14:00", check_out_time: "12:00",
                // H113: 2 nights x 2,499 (tests/helpers/room-price.mjs); 50% down payment paid now.
                senior_pwd_discount: false, subtotal_amount: 4998, discount_amount: 0, total_amount: 4998, amount_paid: 2499, balance_due: 2499 },
        ]);
        assert.ok(rpcCalls[0].body.p_reservations.every((row) => row.payment_status === "paid" && /^MOCK-[A-Z0-9]{8}$/.test(row.payment_reference)));
        const directWritesToRpcTables = calls.filter((call) => ["combined_booking", "reservation", "reservation_status_history"].includes(call.table)
            && call.url.pathname !== "/rest/v1/rpc/create_combined_booking"
            && ["POST", "PATCH", "DELETE"].includes(call.method));
        assert.deepEqual(directWritesToRpcTables, []);
        assert.match(rpcCalls[0].headers.get("authorization") ?? "", /^Bearer request-token$/);
        const notificationCalls = calls.filter((call) => call.table === "notification" && call.method === "POST");
        assert.equal(notificationCalls.length, 1);
        assert.deepEqual(notificationCalls[0].body, {
            user_id: "customer-1",
            reservation_id: 101,
            title: "Combined booking created",
            message: "Your combined booking #77 (room + table) has been created and is pending confirmation.",
            type: "RESERVATION_CREATED",
            is_read: false,
        });
        assert.ok(notificationCalls.every((call) => calls.indexOf(call) > calls.indexOf(rpcCalls[0])));
    });
});

test("Staff guest combined booking sends one notification to the Customer owner", async () => {
    await withSuccessfulDatabase(async (calls) => {
        const response = await invoke(createCombinedBookingController, {
            user_id: "customer-1", reservations: [hotel(), restaurant()], mock_payment: { result: "success" },
        }, {}, "Staff", "staff-1");
        assert.equal(response.statusCode, 201);
        const notifications = calls.filter((call) => call.table === "notification" && call.method === "POST");
        assert.equal(notifications.length, 1);
        assert.equal(notifications[0].body.user_id, "customer-1");
        assert.equal(notifications[0].body.reservation_id, 100);
        assert.equal(notifications[0].body.title, "Combined booking created");
    });
});

test("combined booking rejects a restaurant without hotel_id before inserting", async () => {
    await withSuccessfulDatabase(async (calls) => {
        const response = await invoke(createCombinedBookingController, {
            user_id: "customer-1", reservations: [hotel(), restaurant()],
            mock_payment: { result: "success" },
            mock_payment: { result: "success" },
        });
        assert.equal(response.statusCode, 400);
        assert.equal(response.body.message, "Room and table must belong to the same hotel");
        assert.equal(calls.some((entry) => entry.url.pathname.endsWith("/rpc/create_combined_booking")), false);
    }, { restaurantHotelId: null });
});

test("combined booking accepts a room and table in the same hotel", async () => {
    await withSuccessfulDatabase(async (calls) => {
        const response = await invoke(createCombinedBookingController, {
            user_id: "customer-1", reservations: [hotel(), restaurant()],
            mock_payment: { result: "success" },
        });
        assert.equal(response.statusCode, 201);
        assert.equal(calls.filter((entry) => entry.url.pathname.endsWith("/rpc/create_combined_booking")).length, 1);
    });
});

test("combined booking rejects a room and table in different hotels before inserting", async () => {
    await withSuccessfulDatabase(async (calls) => {
        const response = await invoke(createCombinedBookingController, {
            user_id: "customer-1", reservations: [hotel(), restaurant()],
        });
        assert.equal(response.statusCode, 400);
        assert.equal(response.body.message, "Room and table must belong to the same hotel");
        assert.equal(calls.some((entry) => entry.url.pathname.endsWith("/rpc/create_combined_booking")), false);
    }, { restaurantHotelId: 12 });
});

test("hotel-restaurant endpoint succeeds with one reservation of each type", async () => {
    await withSuccessfulDatabase(async (calls) => {
        const response = await invoke(createHotelRestaurantCombinedBookingController, {
            user_id: "customer-1",
            hotel_reservation: hotel(),
            restaurant_reservation: restaurant(),
            mock_payment: { result: "success" },
        });

        assert.equal(response.statusCode, 201);
        assert.equal(response.body.reservations.length, 2);
        assert.deepEqual(response.body.reservations.map((row) => row.reservation_type).sort(), ["HOTEL", "RESTAURANT"]);
        assert.equal(calls.filter((entry) => entry.url.pathname.endsWith("/rpc/create_combined_booking")).length, 1);
    });
});

test("Customer hotel-restaurant endpoint rejects a missing mock payment before its RPC", async () => {
    await withSuccessfulDatabase(async (calls) => {
        const response = await invoke(createHotelRestaurantCombinedBookingController, {
            user_id: "customer-1", hotel_reservation: hotel(), restaurant_reservation: restaurant(),
        });
        assert.equal(response.statusCode, 400);
        assert.deepEqual(response.body, { error: "Payment required" });
        assert.equal(calls.some((call) => call.url.pathname.endsWith("/rpc/create_combined_booking")), false);
    });
});

test("Staff combined create assigns both child reservations to the selected customer", async () => {
    await withSuccessfulDatabase(async (calls) => {
        const response = await invoke(createHotelRestaurantCombinedBookingController, {
            user_id: "customer-2", hotel_reservation: hotel(), restaurant_reservation: restaurant(),
        }, {}, "Staff", "staff-1");
        assert.equal(response.statusCode, 201);
        assert.equal(response.body.user_id, "customer-2");
        assert.deepEqual(response.body.reservations.map((row) => row.user_id), ["customer-2", "customer-2"]);
        const rpc = calls.find((call) => call.url.pathname.endsWith("/rpc/create_combined_booking"));
        assert.equal(rpc.body.p_user_id, "customer-2");
    }, { customerId: "customer-2" });
});

test("Staff generic combined create validates the selected customer and assigns booking ownership", async () => {
    await withSuccessfulDatabase(async (calls) => {
        const response = await invoke(createCombinedBookingController, {
            user_id: "customer-2", reservations: [hotel(), restaurant()],
        }, {}, "Staff", "staff-1");
        assert.equal(response.statusCode, 201);
        assert.equal(response.body.user_id, "customer-2");
        assert.ok(response.body.reservations.every((row) => row.user_id === "customer-2"));
    }, { customerId: "customer-2" });
});

for (const [label, userId, options] of [
    ["missing user_id", undefined, { targetMissing: true }],
    ["non-customer user_id", "staff-2", { customerId: "staff-2", targetRole: "Staff" }],
    ["nonexistent user_id", "missing-customer", { targetMissing: true }],
]) {
    test(`Staff combined create rejects ${label}`, async () => {
        const response = await withSuccessfulDatabase(async () => invoke(createHotelRestaurantCombinedBookingController, {
            ...(userId ? { user_id: userId } : {}), hotel_reservation: hotel(), restaurant_reservation: restaurant(),
        }, {}, "Staff", "staff-1"), options);
        assert.equal(response.statusCode, 400);
        assert.match(response.body.message, /user_id|customer/i);
    });
}

test("Customer combined create ignores a spoofed user_id and uses the authenticated customer", async () => {
    const req = { body: { user_id: "other-customer", hotel_reservation: hotel(), restaurant_reservation: restaurant(), mock_payment: { result: "success" } }, auth: { user: { id: "customer-1" }, roleName: "Customer" } };
    let advanced = false;
    requireSelfPayload(req, { status() { return this; }, json() {} }, () => { advanced = true; });
    assert.equal(advanced, true);
    assert.equal(req.body.user_id, "customer-1");
    await withSuccessfulDatabase(async (calls) => {
        const response = await invoke(createHotelRestaurantCombinedBookingController, req.body, {}, "Customer", "customer-1");
        assert.equal(response.statusCode, 201);
        assert.equal(calls.find((call) => call.url.pathname.endsWith("/rpc/create_combined_booking")).body.p_user_id, "customer-1");
        assert.equal(calls.some((call) => call.table === "user"), false);
    });
});

for (const status of ["Completed", "Cancelled"]) {
    test(`DELETE combined booking rejects ${status} with a clear cancellation message`, async () => {
        const originalFetch = globalThis.fetch;
        globalThis.fetch = async () => jsonResponse({ code: "22023", message: `Invalid combined booking status transition: ${status} to Cancelled` }, 400);
        try {
            const response = await invoke(deleteCombinedBookingController, {}, { id: "77" });
            assert.equal(response.statusCode, 400);
            assert.deepEqual(response.body, { message: "Only Pending or Confirmed bookings can be cancelled" });
        } finally { globalThis.fetch = originalFetch; }
    });
}

test("DELETE combined booking still cancels a Pending booking", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input) => new URL(String(input)).pathname.endsWith("/rpc/change_combined_booking_status_with_history")
        ? jsonResponse({ combined_booking: { combined_booking_id: 77, user_id: "customer-1", status: "Cancelled" }, reservations: [] })
        : new Response(null, { status: 201 });
    try {
        const response = await invoke(deleteCombinedBookingController, {}, { id: "77" });
        assert.equal(response.statusCode, 204);
        assert.equal(response.sent, true);
    } finally { globalThis.fetch = originalFetch; }
});

for (const reservation of [hotel(), restaurant()]) {
    test(`standalone ${reservation.reservation_type} reservation still succeeds`, async () => {
        await withSuccessfulDatabase(async (calls) => {
            const response = await invoke(reservationControllers.createReservationController, {
                ...reservation,
                user_id: "customer-1",
            }, {}, "Staff", "staff-1");

            assert.equal(response.statusCode, 201);
            assert.equal(response.body.reservation_type, reservation.reservation_type);
            assert.equal(calls.filter((entry) => entry.url.pathname.endsWith("/rpc/create_combined_booking")).length, 0);
            assert.equal(calls.find((entry) => entry.table === "reservation" && entry.method === "POST")?.body.combined_booking_id, undefined);
        });
    });
}

test("POST /reservations rejects attaching a child to a combined booking", async () => {
    const originalFetch = globalThis.fetch;
    let databaseCalled = false;
    globalThis.fetch = async () => { databaseCalled = true; throw new Error("Unexpected database call"); };
    try {
        const response = await invoke(reservationControllers.createReservationController, {
            ...hotel(), user_id: "customer-1", combined_booking_id: 77,
        });
        assert.equal(response.statusCode, 400);
        assert.equal(databaseCalled, false);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("PUT /reservations rejects changing combined_booking_id", async () => {
    const originalFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = async (input, init = {}) => {
        requests.push({ url: String(input), method: init.method ?? "GET" });
        return jsonResponse({
            reservation_id: 12,
            user_id: "customer-1",
            reservation_type: "HOTEL",
            room_id: 1,
            table_id: null,
            check_in_date: CHECK_IN,
            check_out_date: CHECK_OUT,
            status: "Pending",
            combined_booking_id: null,
        });
    };
    globalThis.fetch = withRoomPrice(globalThis.fetch);
    try {
        const response = await invoke(reservationControllers.updateReservationController, { combined_booking_id: 77 }, { id: "12" });
        assert.equal(response.statusCode, 400);
        assert.equal(requests.length, 1);
        assert.equal(requests[0].method, "GET");
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("PUT /reservations cannot change a combined child's HOTEL/RESTAURANT type", async () => {
    const originalFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = async (input, init = {}) => {
        requests.push({ url: String(input), method: init.method ?? "GET" });
        return jsonResponse({
            reservation_id: 12,
            user_id: "customer-1",
            reservation_type: "HOTEL",
            room_id: 1,
            table_id: null,
            check_in_date: CHECK_IN,
            check_out_date: CHECK_OUT,
            status: "Pending",
            combined_booking_id: 77,
        });
    };
    globalThis.fetch = withRoomPrice(globalThis.fetch);
    try {
        const response = await invoke(reservationControllers.updateReservationController, {
            reservation_type: "RESTAURANT",
            room_id: null,
            table_id: 9,
            reservation_date: CHECK_IN,
            start_time: "18:00",
            end_time: "19:00",
        }, { id: "12" });
        assert.equal(response.statusCode, 400);
        assert.equal(requests.length, 1);
        assert.equal(requests[0].method, "GET");
    } finally {
        globalThis.fetch = originalFetch;
    }
});
