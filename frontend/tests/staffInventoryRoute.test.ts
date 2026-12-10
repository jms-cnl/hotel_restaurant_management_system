import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const app = await vite.ssrLoadModule("/src/App.tsx");
test.after(async () => { await vite.close(); });

const staff = { user_id: "staff-1", first_name: "Test", last_name: "Staff", email: "staff@example.test", role: { role_name: "Staff" } };
const authValue = (user: typeof staff | null, loading = false) => ({ user, loading, error: "", sessionWarning: false, login: async () => undefined, register: async () => false, logout: async () => undefined, updateProfile: async () => undefined });
const renderAt = (path: string, user: typeof staff | null, loading = false) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(auth.AuthContext.Provider, { value: authValue(user, loading) }, createElement(app.App))));

test("direct Staff /tables render is inside the manager dark theme", () => {
    const markup = renderAt("/tables", staff);
    assert.match(markup, /class="manager-app customer-app"/);
    assert.match(markup, /<h1>Tables<\/h1>/);
});

test("Rooms to Tables changes the keyed ResourcePage identity", () => {
    const rooms = app.resourcePageForKind("rooms");
    const tables = app.resourcePageForKind("tables");
    assert.equal(rooms.key, "rooms");
    assert.equal(tables.key, "tables");
    assert.notEqual(rooms.key, tables.key);
});

test("auth-loading render uses the dark customer theme", () => {
    const markup = renderAt("/tables", null, true);
    assert.match(markup, /<main class="center customer-app"><span class="loading-indicator" role="status"[^>]*aria-label="Loading session…"/);
});
