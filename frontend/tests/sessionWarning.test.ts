import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import test from "node:test";
import { createServer } from "vite";

process.env.VITE_API_BASE_URL = "/api";
const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const app = await vite.ssrLoadModule("/src/App.tsx");
const sessionWarning = await vite.ssrLoadModule("/src/components/SessionWarning.tsx");
test.after(async () => { await vite.close(); });

const users = [
    { path: "/home", user: { user_id: "customer-1", role: { role_name: "Customer" } } },
    { path: "/tables", user: { user_id: "staff-1", role: { role_name: "Staff" } } },
    { path: "/dashboard", user: { user_id: "admin-1", role: { role_name: "Admin" } } },
];

for (const { path: route, user } of users) {
    test(`${user.role.role_name} idle warning renders a Continue button`, () => {
        const authValue = { user, loading: false, error: "", sessionWarning: true, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} };
        const markup = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [route] },
            createElement(auth.AuthContext.Provider, { value: authValue }, createElement(app.App)),
        ));

        assert.match(markup, /Your session will expire in two minutes due to inactivity/);
        assert.match(markup, /<button[^>]*>Continue<\/button>/);
    });
}

test("Continue reports activity before broadcasting the timer refresh", async () => {
    const element = sessionWarning.SessionWarning();
    const children = Array.isArray(element.props.children) ? element.props.children : [element.props.children];
    const button = children.find(child => child?.type === "button");
    assert.ok(button);

    const originalFetch = globalThis.fetch;
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    const requests: Array<{ url: string; method: string }> = [];
    const activityEvents: string[] = [];
    globalThis.fetch = async (url, init = {}) => {
        requests.push({ url: String(url), method: init.method ?? "GET" });
        return new Response(JSON.stringify({ csrf_token: "test-csrf" }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    Object.defineProperty(globalThis, "window", { configurable: true, value: { dispatchEvent: (event: Event) => { activityEvents.push(event.type); return true; } } });
    try {
        await button.props.onClick();
    } finally {
        globalThis.fetch = originalFetch;
        if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
        else Reflect.deleteProperty(globalThis, "window");
    }

    assert.deepEqual(requests, [{ url: "/api/auth/csrf", method: "POST" }]);
    assert.deepEqual(activityEvents, ["hrms:activity"]);
});
