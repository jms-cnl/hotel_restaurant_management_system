import assert from "node:assert/strict";
import test from "node:test";
import { manilaDate } from "./helpers/dates.mjs";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_KEY = "sb_publishable_test-business-data";
delete process.env.EMAIL_PROVIDER;
delete process.env.APP_BASE_URL;

const email = await import("../dist/services/email-notification.service.js");
const { createReservationNotification } = await import("../dist/services/notification.service.js");
const { SupportMessageEmailObserver } = await import("../dist/services/support-message-observer.js");
const { runWithRequest } = await import("../dist/config/supabase.js");

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const recordingSender = () => { const messages = []; return { messages, send: async (message) => { messages.push(message); return {}; } }; };

/** Captures console.error calls for the duration of `run`. */
const withErrors = async (run) => {
    const original = console.error;
    const errors = [];
    console.error = (...args) => { errors.push(args); };
    try { return { result: await run(), errors }; } finally { console.error = original; }
};

/** Fake PostgREST: `routes(url, method)` returns a Response or undefined (empty list). */
const withFetch = async (routes, run) => {
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => routes(new URL(String(input)), String(init.method ?? "GET").toUpperCase(), init) ?? jsonResponse([]);
    try { return await run(); } finally { await email.flushEmailDeliveries(); globalThis.fetch = original; }
};
const inRequest = (operation) => new Promise((resolve, reject) => runWithRequest({ auth: { user: { id: "staff-1" }, accessToken: "request-token" } }, () => Promise.resolve(operation()).then(resolve, reject)));

test.afterEach(async () => { await email.flushEmailDeliveries(); email.setEmailSenderForTests(undefined); delete process.env.EMAIL_PROVIDER; delete process.env.APP_BASE_URL; });

test("queueEmail: a failing sender never rejects the caller and the log redacts the recipient", async () => {
    email.setEmailSenderForTests({ send: async () => { throw Object.assign(new Error("550 guest@example.test rejected"), { code: "EENVELOPE" }); } });
    const { result, errors } = await withErrors(async () => {
        const returned = email.queueEmail({ to: "guest@example.test", subject: "Hello", text: "t", html: "h" });
        await email.flushEmailDeliveries();
        return returned;
    });
    assert.equal(result, undefined, "queueEmail returns nothing to await");
    assert.equal(errors.length, 1);
    assert.equal(errors[0][0], "[Email] send failed");
    assert.deepEqual(errors[0][1], { subject: "Hello", to: "g***@example.test", code: "EENVELOPE" });
    assert.doesNotMatch(JSON.stringify(errors), /guest@example\.test/);
});

test("queueEmail: a sender that throws synchronously is still contained", async () => {
    email.setEmailSenderForTests({ send: () => { throw new Error("sync"); } });
    const { errors } = await withErrors(async () => { assert.doesNotThrow(() => email.queueEmail({ to: "a@b.test", subject: "S", text: "t", html: "h" })); await email.flushEmailDeliveries(); });
    assert.equal(errors[0][0], "[Email] send failed");
});

test("a misconfigured provider falls back to the console sender and logs '[Email] disabled' once", async () => {
    process.env.EMAIL_PROVIDER = "smtp";
    const originalInfo = console.info;
    const infos = [];
    console.info = (...args) => { infos.push(args.join(" ")); };
    try {
        const { errors } = await withErrors(async () => {
            email.queueEmail({ to: "guest@example.test", subject: "One", text: "t", html: "h" });
            email.queueEmail({ to: "guest@example.test", subject: "Two", text: "t", html: "h" });
            await email.flushEmailDeliveries();
        });
        assert.deepEqual(errors, [["[Email] disabled:", "SMTP_HOST is required when EMAIL_PROVIDER=smtp"]]);
        assert.equal(infos.length, 2, "both messages went to the console sender");
        assert.ok(infos.every((line) => line.includes("g***@example.test") && !line.includes("guest@")));
    } finally { console.info = originalInfo; }
});

test("lookupUserEmail trims the address and returns null with a code-only log on error", async () => {
    await withFetch((url) => url.pathname.endsWith("/user") ? jsonResponse([{ email: "  owner@example.test " }]) : undefined, async () => {
        assert.equal(await inRequest(() => email.lookupUserEmail("customer-1")), "owner@example.test");
    });
    const { errors } = await withErrors(() => withFetch((url) => url.pathname.endsWith("/user") ? jsonResponse({ code: "42501", message: "permission denied for owner@example.test" }, 403) : undefined,
        async () => assert.equal(await inRequest(() => email.lookupUserEmail("customer-1")), null)));
    assert.deepEqual(errors, [["[Email] recipient lookup failed", { code: "42501" }]]);
});

const checkIn = manilaDate(7);
const hotelPart = { reservation_type: "HOTEL", check_in_date: checkIn, check_out_date: manilaDate(8), room: { room_number: "102" }, restaurant_table: null };

/** Runs one reservation notification against a fake PostgREST; returns the in-app row and user lookups. */
const notify = async (event, { userLookup = () => jsonResponse([{ email: "owner@example.test" }]) } = {}) => {
    let inserted;
    const lookups = [];
    await withFetch((url, method, init) => {
        if (url.pathname.endsWith("/notification") && method === "POST") { inserted = JSON.parse(String(init.body)); return new Response(null, { status: 201 }); }
        if (url.pathname.endsWith("/reservation")) return jsonResponse(event.combinedBookingId ? [hotelPart] : hotelPart);
        if (url.pathname.endsWith("/user")) { lookups.push(url); return userLookup(url); }
        return undefined;
    }, () => inRequest(() => createReservationNotification(event)));
    return { inserted, lookups };
};

for (const type of ["RESERVATION_CREATED", "RESERVATION_CONFIRMED", "RESERVATION_REJECTED", "RESERVATION_CANCELLED", "RESERVATION_COMPLETED"]) {
    test(`${type}: one email to the owner with the in-app title and message`, async () => {
        const sender = recordingSender();
        email.setEmailSenderForTests(sender);
        process.env.APP_BASE_URL = "https://app.example.test/";
        const { inserted, lookups } = await notify({ userId: "customer-1", reservationId: 41, type });
        assert.equal(lookups.length, 1);
        assert.equal(lookups[0].searchParams.get("user_id"), "eq.customer-1");
        assert.equal(sender.messages.length, 1);
        const [message] = sender.messages;
        assert.equal(message.to, "owner@example.test");
        assert.equal(message.subject, `Maison Valment: ${inserted.title}`);
        assert.ok(message.text.startsWith(`${inserted.message}\n\nView it here: https://app.example.test/reservations\n`));
    });
}

test("combined booking notifications email the owner too, with no link when APP_BASE_URL is not http(s)", async () => {
    const sender = recordingSender();
    email.setEmailSenderForTests(sender);
    process.env.APP_BASE_URL = "javascript:alert(1)";
    const { inserted } = await notify({ userId: "customer-1", reservationId: 41, type: "RESERVATION_CONFIRMED", combinedBookingId: 12 });
    assert.equal(inserted.title, "Combined booking confirmed");
    assert.equal(sender.messages.length, 1);
    assert.equal(sender.messages[0].subject, "Maison Valment: Combined booking confirmed");
    assert.doesNotMatch(sender.messages[0].text, /View it here/);
    assert.doesNotMatch(sender.messages[0].html, /href=/);
});

test("a failed email lookup still inserts the in-app notification and resolves", async () => {
    const sender = recordingSender();
    email.setEmailSenderForTests(sender);
    const { errors, result } = await withErrors(() => notify({ userId: "customer-1", reservationId: 41, type: "RESERVATION_CONFIRMED" }, { userLookup: () => jsonResponse({ code: "PGRST301", message: "x" }, 500) }));
    assert.equal(result.inserted.type, "RESERVATION_CONFIRMED");
    assert.equal(sender.messages.length, 0);
    assert.ok(errors.some(([label]) => label === "[Email] recipient lookup failed"));
});

test("a sender that never finishes does not delay createReservationNotification", async () => {
    let release;
    const hanging = new Promise((resolve) => { release = resolve; });
    let started = false;
    email.setEmailSenderForTests({ send: async () => { started = true; await hanging; return {}; } });
    let inserted;
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/notification")) { inserted = true; return new Response(null, { status: 201 }); }
        if (url.pathname.endsWith("/user")) return jsonResponse([{ email: "owner@example.test" }]);
        return jsonResponse(hotelPart);
    };
    try {
        const outcome = await Promise.race([
            inRequest(() => createReservationNotification({ userId: "customer-1", reservationId: 41, type: "RESERVATION_CREATED" })).then(() => "resolved"),
            new Promise((resolve) => setTimeout(() => resolve("timed out"), 2000)),
        ]);
        assert.equal(outcome, "resolved");
        assert.equal(inserted, true);
        while (!started) await new Promise((resolve) => setTimeout(resolve, 5));
    } finally {
        release();
        await email.flushEmailDeliveries();
        globalThis.fetch = original;
    }
});

const resolvedEvent = (extra = {}) => ({ type: "status_changed", supportMessageId: 23, actorId: "admin-1", previousStatus: "open", newStatus: "resolved", ...extra });
const adminRequest = { headers: {}, auth: { user: { id: "admin-1" }, accessToken: "support-token" } };

test("support observer: resolving queues one email with the truncated subject", async () => {
    const sender = recordingSender();
    email.setEmailSenderForTests(sender);
    process.env.APP_BASE_URL = "http://localhost:5173";
    const longSubject = `Booking help ${"x".repeat(100)}`;
    await withFetch(() => undefined, async () => {
        new SupportMessageEmailObserver(adminRequest).update(resolvedEvent({ message: { customer_id: "user-123", subject: longSubject, customer: { email: "customer@example.test" } } }));
    });
    assert.equal(sender.messages.length, 1);
    const [message] = sender.messages;
    assert.equal(message.to, "customer@example.test");
    assert.equal(message.subject, "Maison Valment: Support message resolved");
    assert.ok(message.text.startsWith(`Your support message "${longSubject.slice(0, 80)}" has been resolved.\n\nView it here: http://localhost:5173/support`));
});

test("support observer: without the row it reads the message and the customer's email", async () => {
    const sender = recordingSender();
    email.setEmailSenderForTests(sender);
    const paths = [];
    await withFetch((url) => {
        paths.push(url.pathname);
        if (url.pathname.endsWith("/support_message")) return jsonResponse([{ customer_id: "user-123", subject: "Late check-out" }]);
        if (url.pathname.endsWith("/user")) return jsonResponse([{ email: "customer@example.test" }]);
        return undefined;
    }, () => inRequest(() => new SupportMessageEmailObserver(adminRequest).update(resolvedEvent())));
    assert.deepEqual(paths, ["/rest/v1/support_message", "/rest/v1/user"]);
    assert.equal(sender.messages[0]?.text.split("\n")[0], 'Your support message "Late check-out" has been resolved.');
});

test("support observer: reopening or submitting queues nothing", async () => {
    const sender = recordingSender();
    email.setEmailSenderForTests(sender);
    await withFetch(() => { throw new Error("no request expected"); }, async () => {
        const observer = new SupportMessageEmailObserver(adminRequest);
        observer.update(resolvedEvent({ previousStatus: "resolved", newStatus: "open", message: { customer_id: "user-123", subject: "S", customer: { email: "c@example.test" } } }));
        observer.update({ type: "submitted", supportMessageId: 23, actorId: "user-123", newStatus: "open" });
    });
    assert.equal(sender.messages.length, 0);
});

test("support observer: a lookup failure does not throw", async () => {
    const sender = recordingSender();
    email.setEmailSenderForTests(sender);
    const { errors } = await withErrors(() => withFetch(() => jsonResponse({ code: "42501", message: "denied" }, 403),
        () => inRequest(() => assert.doesNotThrow(() => new SupportMessageEmailObserver(adminRequest).update(resolvedEvent())))));
    assert.equal(sender.messages.length, 0);
    assert.ok(errors.some(([label]) => label === "[Email] recipient lookup failed"));
});

test("EMAIL_PROVIDER=noop skips the email step entirely: no recipient lookup", async () => {
    process.env.EMAIL_PROVIDER = "noop";
    const { inserted, lookups } = await notify({ userId: "customer-1", reservationId: 41, type: "RESERVATION_CONFIRMED" });
    assert.equal(inserted.type, "RESERVATION_CONFIRMED");
    assert.equal(lookups.length, 0);
});
