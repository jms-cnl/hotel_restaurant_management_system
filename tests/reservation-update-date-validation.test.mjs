import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";

const [{ updateReservationController }, { runWithRequest }] = await Promise.all([
    import("../dist/controllers/reservation.controller.js"),
    import("../dist/config/supabase.js"),
]);

const jsonResponse = (body) => new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" },
});

const pastReservation = {
    reservation_id: 12,
    user_id: "customer-1",
    reservation_type: "HOTEL",
    room_id: 1,
    table_id: null,
    check_in_date: "2000-01-10",
    check_out_date: "2000-01-12",
    status: "Pending",
    special_request: null,
    combined_booking_id: null,
};

const invokeUpdate = async (payload) => {
    const originalFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const method = (init.method ?? "GET").toUpperCase();
        requests.push({ url, method });
        if (method === "GET" && url.searchParams.get("select") === "*") return jsonResponse(pastReservation);
        if (method === "GET") return jsonResponse([]);
        if (method === "PATCH") return jsonResponse({ ...pastReservation, ...JSON.parse(String(init.body)) });
        throw new Error(`Unexpected database request: ${method} ${url}`);
    };

    const req = { body: payload, params: { id: "12" }, headers: {}, auth: { user: { id: "customer-1" }, accessToken: "request-token" } };
    const res = {
        statusCode: 200,
        body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };
    const originalError = console.error;
    console.error = () => undefined;
    try {
        await new Promise((resolve) => runWithRequest(req, () => { updateReservationController(req, res).then(resolve); }));
    } finally {
        console.error = originalError;
        globalThis.fetch = originalFetch;
    }
    return { response: res, requests };
};

test("PUT on a past reservation allows a non-date edit", async () => {
    const { response, requests } = await invokeUpdate({ special_request: "Quiet room" });
    assert.equal(response.statusCode, 200);
    assert.ok(requests.some((request) => request.method === "PATCH"));
});

test("PUT changing a reservation to a past date returns 400", async () => {
    const { response, requests } = await invokeUpdate({ check_in_date: "2000-01-11", check_out_date: "2000-01-13" });
    assert.equal(response.statusCode, 400);
    assert.equal(requests.some((request) => request.method === "PATCH"), false);
});

test("PUT changing a reservation to a valid future range succeeds", async () => {
    const { response, requests } = await invokeUpdate({ check_in_date: "2999-12-10", check_out_date: "2999-12-12" });
    assert.equal(response.statusCode, 200);
    assert.ok(requests.some((request) => request.method === "PATCH"));
});
