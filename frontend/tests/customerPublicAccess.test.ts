import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import test from "node:test";
import { createServer } from "vite";
import type { User } from "../src/types.ts";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const app = await vite.ssrLoadModule("/src/App.tsx");
const layout = await vite.ssrLoadModule("/src/components/CustomerLayout.tsx");
const access = await vite.ssrLoadModule("/src/appAccess.ts");
const api = await vite.ssrLoadModule("/src/api.ts");
test.after(async () => { await vite.close(); });

const user = (roleName: string): User => ({ user_id: roleName, role_id: 1, email: "guest@example.test", role: { role_name: roleName } });
const authValue = (currentUser: User | null) => ({ user: currentUser, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} });
const renderAt = (route: string, currentUser: User | null = null) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [route] }, createElement(auth.AuthContext.Provider, { value: authValue(currentUser) }, createElement(app.App))));

for (const [route, content] of [["/home", "Loading hotel details"], ["/hotels/8", "Loading hotel details"], ["/restaurants/3", "Loading restaurant details"]]) {
    test(`logged-out visitor can render ${route} in the Customer layout`, () => {
        const markup = renderAt(route);
        assert.match(markup, new RegExp(content));
        assert.match(markup, /Login/);
        assert.match(markup, /Register/);
        assert.doesNotMatch(markup.replace(/<[^>]*>/g, ""), /My Reservations|My Profile|Notifications|Sign out|Support/);
    });
}

test("logged-out Customer navigation offers only public navigation and sign-in actions", () => {
    const markup = renderToStaticMarkup(createElement(MemoryRouter, {}, createElement(auth.AuthContext.Provider, { value: authValue(null) }, createElement(layout.CustomerLayout, { children: "Public content" }))));
    assert.match(markup, /Login/);
    assert.match(markup, /Register/);
    assert.doesNotMatch(markup.replace(/<[^>]*>/g, ""), /My Reservations|My Profile|Notifications|Sign out|Support/);
    assert.match(markup, /aria-label="Switch to light mode"/);
});

test("account-required actions send the current in-app path through login and return after login", () => {
    const from = { pathname: "/hotels/8", search: "?room=4", hash: "#rooms" };
    const target = access.loginRequiredTarget(from);
    assert.deepEqual(target, { pathname: "/login", state: { from: "/hotels/8?room=4#rooms" } });
    assert.equal(access.postLoginPath(target.state.from, user("Customer")), "/hotels/8?room=4#rooms");
});

test("protected customer and manager pages send logged-out visitors to login with a return path", () => {
    for (const route of ["/profile", "/reservations", "/combined-bookings", "/support", "/notifications", "/dashboard", "/bookings"]) {
        assert.deepEqual(access.loginRequiredTarget(route), { pathname: "/login", state: { from: route } });
    }
});

test("post-login return paths reject external, absolute, and protocol-relative URLs", () => {
    for (const unsafe of ["https://evil.example/path", "//evil.example/path", "javascript:alert(1)", "\\\\evil.example\\path"]) {
        assert.equal(access.postLoginPath(unsafe, user("Customer")), "/home");
    }
});

test("anonymous session restore does not dispatch the session-expired flow", async () => {
    const originalFetch = globalThis.fetch;
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    const events: string[] = [];
    Object.defineProperty(globalThis, "window", { configurable: true, value: { dispatchEvent: (event: Event) => { events.push(event.type); return true; } } });
    globalThis.fetch = async () => new Response(JSON.stringify({ message: "Authentication required" }), { status: 401 });
    try { await assert.rejects(api.apiGet("/auth/session")); }
    finally {
        globalThis.fetch = originalFetch;
        if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
        else Reflect.deleteProperty(globalThis, "window");
    }
    assert.deepEqual(events, []);
});

test("logged-in Customer, Staff, and Admin keep their current public-route destinations", () => {
    for (const [roleName, route, expected] of [["Customer", "/home", "Loading hotel details"], ["Staff", "/home", "Dashboard"], ["Admin", "/home", "Dashboard"]]) {
        const markup = renderAt(route, user(roleName));
        assert.match(markup, new RegExp(expected));
    }
});
