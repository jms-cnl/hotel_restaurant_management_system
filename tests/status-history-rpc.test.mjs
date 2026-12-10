import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ changeReservationStatus }, { changeCombinedBookingStatus }] = await Promise.all([
    import("../dist/services/reservation.service.js"),
    import("../dist/services/combined-booking.service.js"),
]);

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" },
});

test("reservation status writes use one atomic RPC before notifications", async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    const reservation = { reservation_id: 31, user_id: "owner-1", status: "Confirmed" };
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const method = String(init.method ?? "GET").toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url, method, body });
        if (url.pathname.endsWith("/rpc/change_reservation_status_with_history")) return jsonResponse(reservation);
        if (url.pathname === "/rest/v1/notification" && method === "POST") return new Response(null, { status: 201 });
        throw new Error(`Unexpected ${method} ${url.pathname}`);
    };
    try {
        const result = await changeReservationStatus(31, { status: "Confirmed", remarks: "approved" }, "staff-1");
        assert.deepEqual(result, reservation);
        const rpcCalls = calls.filter((call) => call.url.pathname.endsWith("/rpc/change_reservation_status_with_history"));
        assert.equal(rpcCalls.length, 1);
        assert.deepEqual(rpcCalls[0].body, {
            p_reservation_id: 31,
            p_status: "Confirmed",
            p_remarks: "approved",
            p_changed_by: "staff-1",
        });
        assert.equal(calls.some((call) => call.url.pathname === "/rest/v1/reservation" && ["PATCH", "POST"].includes(call.method)), false);
        assert.equal(calls.some((call) => call.url.pathname === "/rest/v1/reservation_status_history"), false);
        assert.ok(calls.findIndex((call) => call.url.pathname.endsWith("/rpc/change_reservation_status_with_history"))
            < calls.findIndex((call) => call.url.pathname === "/rest/v1/notification"));
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("combined status and child history writes use one RPC and preserve parent response shape", async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    const parent = { combined_booking_id: 50, status: "Cancelled", user_id: "owner-1" };
    let currentStatus = "Cancelled";
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const method = String(init.method ?? "GET").toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url, method, body });
        if (url.pathname.endsWith("/rpc/change_combined_booking_status_with_history")) {
            return jsonResponse({
                combined_booking: { ...parent, status: currentStatus },
                reservations: [{ reservation_id: 61, user_id: "owner-1" }, { reservation_id: 62, user_id: "owner-2" }],
            });
        }
        if (url.pathname === "/rest/v1/combined_booking" && method === "GET") {
            return new Response(JSON.stringify({ status: "Confirmed", reservation: [
                { reservation_id: 61, reservation_type: "HOTEL", check_out_date: "2026-12-01" },
                { reservation_id: 62, reservation_type: "RESTAURANT", reservation_date: "2026-12-01", end_time: "18:00:00" },
            ] }), { status: 200, headers: { "Content-Type": "application/vnd.pgrst.object+json" } });
        }
        if (url.pathname === "/rest/v1/reservation" && method === "GET") return jsonResponse([
            { reservation_id: 61, reservation_type: "HOTEL", room_id: 4, user_id: "owner-1" },
            { reservation_id: 62, reservation_type: "RESTAURANT", table_id: 9, user_id: "owner-2" },
        ]);
        if (url.pathname === "/rest/v1/notification" && method === "POST") return new Response(null, { status: 201 });
        throw new Error(`Unexpected ${method} ${url.pathname}`);
    };
    try {
        for (const [status, statusType] of [["Confirmed", "RESERVATION_CONFIRMED"], ["Rejected", "RESERVATION_REJECTED"], ["Cancelled", "RESERVATION_CANCELLED"], ["Completed", "RESERVATION_COMPLETED"]]) {
            currentStatus = status;
            calls.length = 0;
            const result = await changeCombinedBookingStatus(50, { status, remarks: "requested" }, "staff-1");
            assert.deepEqual(result, { ...parent, status });
            const rpcCalls = calls.filter((call) => call.url.pathname.endsWith("/rpc/change_combined_booking_status_with_history"));
            assert.equal(rpcCalls.length, 1);
            assert.deepEqual(rpcCalls[0].body, {
                p_combined_booking_id: 50,
                p_status: status,
                p_remarks: "requested",
                p_changed_by: "staff-1",
            });
            assert.equal(calls.some((call) => ["/rest/v1/combined_booking", "/rest/v1/reservation", "/rest/v1/reservation_status_history"].includes(call.url.pathname)
                && ["PATCH", "POST", "DELETE"].includes(call.method)), false);
            const notifications = calls.filter((call) => call.url.pathname === "/rest/v1/notification" && call.method === "POST");
            assert.equal(notifications.length, 1);
            assert.deepEqual(notifications[0].body, {
                user_id: "owner-1",
                reservation_id: 61,
                title: `Combined booking ${status.toLowerCase()}`,
                message: `Your combined booking #50 has been ${status.toLowerCase()}.`,
                type: statusType,
                is_read: false,
            });
        }
    } finally {
        globalThis.fetch = originalFetch;
    }
});

for (const [code, expectedStatus, message] of [["42501", 401, "database detail"], ["P0001", 403, "FORBIDDEN: update blocked"], ["P0002", 404, "database detail"], ["22023", 400, "database detail"], ["23P01", 409, "database detail"]]) {
    test(`reservation status RPC maps SQLSTATE ${code} to HTTP ${expectedStatus}`, async () => {
        const originalFetch = globalThis.fetch;
        globalThis.fetch = async () => jsonResponse({ code, message, details: null, hint: null }, 400);
        try {
            await assert.rejects(
                changeReservationStatus(31, { status: "Confirmed" }, "staff-1"),
                (error) => error.statusCode === expectedStatus,
            );
        } finally {
            globalThis.fetch = originalFetch;
        }
    });
}

test("combined status RPC maps SQLSTATE errors to the same HTTP statuses", async () => {
    const originalFetch = globalThis.fetch;
    const codes = [["42501", 401, "database detail"], ["P0001", 403, "FORBIDDEN: update blocked"], ["P0002", 404, "database detail"], ["22023", 400, "database detail"], ["23P01", 409, "database detail"]];
    let selectedError = codes[0];
    globalThis.fetch = async () => jsonResponse({ code: selectedError[0], message: "database detail", details: null, hint: null }, 400);
    try {
        for (const [code, expectedStatus, message] of codes) {
            selectedError = [code, expectedStatus, message];
            globalThis.fetch = async () => jsonResponse({ code, message, details: null, hint: null }, 400);
            await assert.rejects(
                changeCombinedBookingStatus(50, { status: "Cancelled" }, "staff-1"),
                (error) => error.statusCode === expectedStatus,
            );
        }
    } finally {
        globalThis.fetch = originalFetch;
    }
});

const completionNow = (value) => new Date(value);
const withCompletionFetch = async ({ reservation, combined, rpcError }, run) => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const method = String(init.method ?? "GET").toUpperCase();
        calls.push({ url, method });
        if (url.pathname.endsWith("/rpc/change_reservation_status_with_history")) {
            return rpcError ? jsonResponse({ code: "22023", message: "Invalid reservation status transition" }, 400) : jsonResponse({ reservation_id: 31, user_id: "owner-1", status: "Completed" });
        }
        if (url.pathname.endsWith("/rpc/change_combined_booking_status_with_history")) {
            return rpcError ? jsonResponse({ code: "22023", message: "Invalid reservation status transition" }, 400) : jsonResponse({ combined_booking: { combined_booking_id: 50, status: "Completed" }, reservations: [{ reservation_id: 61, user_id: "owner-1" }, { reservation_id: 62, user_id: "owner-1" }] });
        }
        if (url.pathname.endsWith("/reservation")) return jsonResponse(reservation ?? combined?.reservation ?? []);
        if (url.pathname.endsWith("/combined_booking")) return jsonResponse(combined);
        if (url.pathname.endsWith("/notification")) return new Response(null, { status: 201 });
        throw new Error(`Unexpected ${method} ${url.pathname}`);
    };
    try { await run(calls); } finally { globalThis.fetch = originalFetch; }
};

test("hotel completion is blocked before Manila checkout and allowed on or after checkout", async () => {
    const reservation = { reservation_id: 31, user_id: "owner-1", status: "Confirmed", reservation_type: "HOTEL", check_out_date: "2026-12-20" };
    await withCompletionFetch({ reservation }, async (calls) => {
        await assert.rejects(changeReservationStatus(31, { status: "Completed" }, "staff-1", completionNow("2026-12-19T15:59:00.000Z")), (error) => error.statusCode === 400 && error.message === "Reservation can only be completed after it ends.");
        assert.equal(calls.some(({ url }) => url.pathname.endsWith("/rpc/change_reservation_status_with_history")), false);
    });
    for (const now of ["2026-12-19T16:00:00.000Z", "2026-12-20T16:00:00.000Z"]) {
        await withCompletionFetch({ reservation }, async (calls) => {
            await changeReservationStatus(31, { status: "Completed" }, "staff-1", completionNow(now));
            assert.equal(calls.some(({ url }) => url.pathname.endsWith("/rpc/change_reservation_status_with_history")), true);
        });
    }
});

test("restaurant completion checks the end time in Manila", async () => {
    const reservation = { reservation_id: 31, user_id: "owner-1", status: "Confirmed", reservation_type: "RESTAURANT", reservation_date: "2026-12-20", end_time: "18:00:00" };
    await withCompletionFetch({ reservation }, async (calls) => {
        await assert.rejects(changeReservationStatus(31, { status: "Completed" }, "staff-1", completionNow("2026-12-20T09:59:00.000Z")), (error) => error.statusCode === 400 && error.message === "Reservation can only be completed after it ends.");
        assert.equal(calls.some(({ url }) => url.pathname.endsWith("/rpc/change_reservation_status_with_history")), false);
    });
    await withCompletionFetch({ reservation }, async (calls) => {
        await changeReservationStatus(31, { status: "Completed" }, "staff-1", completionNow("2026-12-20T10:00:00.000Z"));
        assert.equal(calls.some(({ url }) => url.pathname.endsWith("/rpc/change_reservation_status_with_history")), true);
    });
});

test("combined completion requires both hotel and dining children to have ended", async () => {
    const combined = { combined_booking_id: 50, status: "Confirmed", reservation: [
        { reservation_id: 61, status: "Confirmed", reservation_type: "HOTEL", check_out_date: "2026-12-20" },
        { reservation_id: 62, status: "Confirmed", reservation_type: "RESTAURANT", reservation_date: "2026-12-20", end_time: "18:00:00" },
    ] };
    await withCompletionFetch({ combined }, async (calls) => {
        await assert.rejects(changeCombinedBookingStatus(50, { status: "Completed" }, "staff-1", completionNow("2026-12-20T09:59:00.000Z")), (error) => error.statusCode === 400 && error.message === "Combined booking can only be completed after both reservations end.");
        assert.equal(calls.some(({ url }) => url.pathname.endsWith("/rpc/change_combined_booking_status_with_history")), false);
    });
    await withCompletionFetch({ combined }, async (calls) => {
        await changeCombinedBookingStatus(50, { status: "Completed" }, "staff-1", completionNow("2026-12-20T10:00:00.000Z"));
        assert.equal(calls.some(({ url }) => url.pathname.endsWith("/rpc/change_combined_booking_status_with_history")), true);
    });
});

test("Pending to Completed still goes through the existing transition check", async () => {
    await withCompletionFetch({ reservation: { reservation_id: 31, user_id: "owner-1", status: "Pending", reservation_type: "HOTEL", check_out_date: "2026-12-20" }, rpcError: true }, async (calls) => {
        await assert.rejects(changeReservationStatus(31, { status: "Completed" }, "staff-1", completionNow("2026-12-21T00:00:00.000Z")), (error) => error.statusCode === 400 && error.message === "Invalid reservation status transition");
        assert.equal(calls.some(({ url }) => url.pathname.endsWith("/rpc/change_reservation_status_with_history")), true);
    });
});
