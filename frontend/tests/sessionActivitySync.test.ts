import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const sessionSync = await vite.ssrLoadModule("/src/sessionActivitySync.ts");
const api = await vite.ssrLoadModule("/src/api.ts");
test.after(async () => { await vite.close(); });

const activeStatus = (userId: string, roleName: string, lastActivityAt: string) => ({
    user: { id: userId, email: `${userId}@example.test` },
    profile: { user_id: userId, role_id: 1, role_name: roleName },
    session: { last_activity_at: lastActivityAt },
});

test("same-user activity clears a warning using the server activity deadline", async () => {
    const now = Date.parse("2026-12-06T08:00:00.000Z");
    const calls: string[] = [];
    const states: Array<{ expiresAt: number; warning: boolean }> = [];
    const result = await sessionSync.recheckSessionAfterSignal("user-a", {
        now: () => now,
        getSessionStatus: async () => { calls.push("GET /auth/session"); return activeStatus("user-a", "Staff", "2026-12-06T07:59:00.000Z"); },
        getCurrentUser: async () => { calls.push("GET /users/me"); throw new Error("same user does not need a profile reload"); },
        clearPreviousState: () => { calls.push("clear state"); },
        clearCsrf: () => { calls.push("clear CSRF"); },
        setActiveSession: (expiresAt, warning) => states.push({ expiresAt, warning }),
        expireSession: () => { calls.push("expire"); },
    });
    assert.equal(result.kind, "same-user");
    assert.deepEqual(calls, ["GET /auth/session"]);
    assert.deepEqual(states, [{ expiresAt: now + 14 * 60_000, warning: false }]);
});

for (const [newRole, landingPath] of [["Customer", "/home"], ["Staff", "/dashboard"]] as const) {
test(`different-user activity clears prior state before GET-only rehydration and routes ${newRole} correctly`, async () => {
    const now = Date.parse("2026-12-06T08:00:00.000Z");
    const state = { userId: "user-a", cachedList: ["private-a"], csrf: "csrf-a" as string | null };
    const calls: Array<{ method: string; url: string }> = [];
    const originalFetch = globalThis.fetch;
    api.clearCsrfToken();
    globalThis.fetch = async (url, init = {}) => {
        const request = { method: String(init.method ?? "GET"), url: String(url) };
        calls.push(request);
        const body = request.url.endsWith("/auth/session")
            ? activeStatus("user-b", newRole, "2026-12-06T07:59:00.000Z")
            : { user_id: "user-b", role: { role_name: newRole }, email: "user-b@example.test" };
        return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const actions: string[] = [];
    let result;
    try { result = await sessionSync.recheckSessionAfterSignal("user-a", {
        now: () => now,
        getSessionStatus: () => api.apiGet("/auth/session"),
        clearPreviousState: () => { actions.push("clear prior state"); state.userId = ""; state.cachedList = []; },
        clearCsrf: () => { actions.push("clear CSRF"); state.csrf = null; api.clearCsrfToken(); },
        getCurrentUser: async () => {
            assert.deepEqual(state, { userId: "", cachedList: [], csrf: null });
            return api.apiGet("/users/me");
        },
        setActiveSession: () => { actions.push("same user"); },
        expireSession: () => { actions.push("expire"); },
    }); }
    finally { globalThis.fetch = originalFetch; api.clearCsrfToken(); }
    assert.equal(result.kind, "different-user");
    assert.equal(result.user.user_id, "user-b");
    assert.equal(result.expiresAt, now + (newRole === "Customer" ? 29 : 14) * 60_000);
    assert.equal(result.landingPath, landingPath);
    assert.deepEqual(actions, ["clear prior state", "clear CSRF"]);
    assert.deepEqual(calls, [
        { method: "GET", url: "/api/auth/session" },
        { method: "GET", url: "/api/users/me" },
    ]);
});
}

test("an activity signal received after logout does not recheck or restore a user", async () => {
    const calls: string[] = [];
    const result = await sessionSync.recheckSessionAfterSignal(null, {
        getSessionStatus: async () => { calls.push("GET /auth/session"); return activeStatus("user-b", "Customer", "2026-12-06T07:59:00.000Z"); },
        getCurrentUser: async () => { calls.push("GET /users/me"); throw new Error("logged-out tabs must not restore a user"); },
        clearPreviousState: () => { calls.push("clear state"); },
        clearCsrf: () => { calls.push("clear CSRF"); },
        setActiveSession: () => { calls.push("active"); },
        expireSession: () => { calls.push("expire"); },
    });
    assert.deepEqual(result, { kind: "ignored" });
    assert.deepEqual(calls, []);
});

test("logged-out activity expires local state and routes to sign-in", async () => {
    const calls: string[] = [];
    const result = await sessionSync.recheckSessionAfterSignal("user-a", {
        getSessionStatus: async () => { calls.push("GET /auth/session"); throw Object.assign(new Error("Not authenticated"), { status: 401 }); },
        getCurrentUser: async () => { calls.push("GET /users/me"); throw new Error("must not load a user"); },
        clearPreviousState: () => { calls.push("clear state"); },
        clearCsrf: () => { calls.push("clear CSRF"); },
        setActiveSession: () => { calls.push("active"); },
        expireSession: () => { calls.push("sign in"); },
    });
    assert.deepEqual(result, { kind: "expired", landingPath: "/login" });
    assert.deepEqual(calls, ["GET /auth/session", "clear state", "clear CSRF", "sign in"]);
});

test("a transient session-status failure preserves state without extending the deadline", async () => {
    const calls: string[] = [];
    const result = await sessionSync.recheckSessionAfterSignal("user-a", {
        getSessionStatus: async () => { calls.push("GET /auth/session"); throw Object.assign(new Error("Temporarily unavailable"), { status: 503 }); },
        getCurrentUser: async () => { calls.push("GET /users/me"); throw new Error("must not reload the profile"); },
        clearPreviousState: () => { calls.push("clear state"); },
        clearCsrf: () => { calls.push("clear CSRF"); },
        setActiveSession: () => { calls.push("extend deadline"); },
        expireSession: () => { calls.push("expire"); },
    });
    assert.deepEqual(result, { kind: "unavailable" });
    assert.deepEqual(calls, ["GET /auth/session"]);
});
test("server-expired activity does not reset the local deadline", async () => {
    const calls: string[] = [];
    const result = await sessionSync.recheckSessionAfterSignal("user-a", {
        now: () => Date.parse("2026-12-06T08:00:00.000Z"),
        getSessionStatus: async () => activeStatus("user-a", "Staff", "2026-12-06T07:40:00.000Z"),
        getCurrentUser: async () => { calls.push("GET /users/me"); throw new Error("must not load a user"); },
        clearPreviousState: () => { calls.push("clear state"); },
        clearCsrf: () => { calls.push("clear CSRF"); },
        setActiveSession: () => { calls.push("active"); },
        expireSession: () => { calls.push("expired"); },
    });
    assert.deepEqual(result, { kind: "expired", landingPath: "/login" });
    assert.deepEqual(calls, ["clear state", "clear CSRF", "expired"]);
});
test("missing BroadcastChannel uses storage events with only the activity signal and timestamp", () => {
    const stored: Array<[string, string]> = [];
    let storageListener: ((event: { key: string | null; newValue: string | null }) => void) | undefined;
    const received: unknown[] = [];
    const sync = sessionSync.createSessionActivitySync(message => received.push(message), {
        createBroadcastChannel: () => undefined,
        storage: { setItem: (key: string, value: string) => stored.push([key, value]) },
        addStorageListener: listener => { storageListener = listener; },
        removeStorageListener: listener => { if (storageListener === listener) storageListener = undefined; },
        now: () => 1234,
    });
    sync.publish();

    assert.deepEqual(JSON.parse(stored[0][1]), { type: "activity", timestamp: 1234 });
    storageListener?.({ key: stored[0][0], newValue: stored[0][1] });
    assert.deepEqual(received, [{ type: "activity", timestamp: 1234 }]);
    sync.close();
    assert.equal(storageListener, undefined);
});

test("disposing the activity channel closes it and removes its message handler", () => {
    const sent: unknown[] = [];
    const channel = { onmessage: null as null | ((event: { data: unknown }) => void), closed: false, postMessage: (message: unknown) => sent.push(message), close() { this.closed = true; } };
    const sync = sessionSync.createSessionActivitySync(() => {}, { createBroadcastChannel: () => channel, now: () => 123 });
    assert.equal(typeof channel.onmessage, "function");
    sync.publish();
    assert.deepEqual(sent, [{ type: "activity", timestamp: 123 }]);
    sync.close();
    assert.equal(channel.closed, true);
    assert.equal(channel.onmessage, null);
});
