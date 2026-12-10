import assert from "node:assert/strict";
import test from "node:test";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";
process.env.SUPABASE_SESSION_STORE_SERVICE_ROLE_KEY = "sb_secret_test-session-store";
process.env.HRMS_SESSION_ENCRYPTION_KEY = Buffer.alloc(32, 3).toString("base64");
process.env.HRMS_SESSION_ENCRYPTION_KEY_VERSION = "1";

const { updateCurrentUserController } = await import("../dist/controllers/user.controller.js");
const { registerController } = await import("../dist/controllers/auth.controller.js");

const PHONE_MESSAGE = "Enter a valid phone number (7–15 digits; spaces, dashes, brackets and a leading + are allowed).";
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" } });
const response = () => ({
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    cookie() { return this; },
});
const withFetch = async (handler, run) => {
    const original = globalThis.fetch;
    globalThis.fetch = handler;
    try { await run(); } finally { globalThis.fetch = original; }
};
const rejectFetch = async () => { throw new Error("Invalid phone must not reach Supabase"); };

const invalidPhones = ["call me", "12345", "1234567890123456", "++63 917 555 0100", "63+9175550100", "0917.555.0100"];

for (const phone of invalidPhones) {
    test(`register rejects invalid phone ${JSON.stringify(phone)} with 400`, async () => {
        const res = response();
        await withFetch(rejectFetch, () => registerController({ body: { email: "new@example.test", password: "ValidPass1!", first_name: "New", last_name: "Guest", phone } }, res));
        assert.equal(res.statusCode, 400);
        assert.equal(res.body.message, PHONE_MESSAGE);
    });

    test(`profile update rejects invalid phone ${JSON.stringify(phone)} with 400`, async () => {
        const res = response();
        await withFetch(rejectFetch, () => updateCurrentUserController({ body: { phone }, auth: { accessToken: "verified-token" } }, res));
        assert.equal(res.statusCode, 400);
        assert.equal(res.body.message, PHONE_MESSAGE);
    });
}

const signupFetch = (calls) => async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/signup") {
        calls.push(JSON.parse(init.body));
        return json({ id: "user-1", email: "new@example.test", app_metadata: {}, user_metadata: {} });
    }
    throw new Error(`Unexpected request: ${url}`);
};

for (const phone of ["+63 (917) 555-0100", " 555 0100 ", "", undefined]) {
    test(`register accepts phone ${JSON.stringify(phone)}`, async () => {
        const calls = [];
        const res = response();
        await withFetch(signupFetch(calls), () => registerController({ body: { email: "new@example.test", password: "ValidPass1!", first_name: "New", last_name: "Guest", phone } }, res));
        assert.equal(res.statusCode, 201);
        assert.equal(calls.length, 1);
    });
}

for (const phone of ["+63 (917) 555-0100", "", "   "]) {
    test(`profile update accepts phone ${JSON.stringify(phone)}`, async () => {
        let payload;
        const res = response();
        await withFetch(async (input, init = {}) => {
            const url = String(input);
            if (url.endsWith("/auth/v1/user")) return json({ id: "user-1" });
            if (url.includes("/rest/v1/user?")) { payload = JSON.parse(init.body); return json({ user_id: "user-1", phone: payload.phone }); }
            throw new Error(`Unexpected request: ${url}`);
        }, () => updateCurrentUserController({ body: { phone }, auth: { accessToken: "verified-token" } }, res));
        assert.equal(res.statusCode, 200);
        assert.equal(payload.phone, phone.trim());
    });
}
