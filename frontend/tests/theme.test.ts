import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import test from "node:test";
import { createServer } from "vite";

process.env.VITE_API_BASE_URL = "/api";
const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const theme = await vite.ssrLoadModule("/src/theme.ts");
const auth = await vite.ssrLoadModule("/src/auth.tsx");
const app = await vite.ssrLoadModule("/src/App.tsx");
test.after(async () => { await vite.close(); });

test("readStoredTheme defaults to dark and accepts only the exact light value", () => {
    assert.equal(theme.readStoredTheme(), "dark");
    assert.equal(theme.readStoredTheme({ getItem: () => "light" }), "light");
    assert.equal(theme.readStoredTheme({ getItem: () => "garbage" }), "dark");
    assert.equal(theme.readStoredTheme({ getItem: () => { throw new Error("blocked"); } }), "dark");
});

test("storeTheme ignores storage failures", () => {
    assert.doesNotThrow(() => theme.storeTheme("light", { setItem: () => { throw new Error("blocked"); } }));
});

test("applyTheme writes the dataset value to a supplied root", () => {
    const root = { dataset: {} as Record<string, string> };
    theme.applyTheme("light", root);
    assert.equal(root.dataset.theme, "light");
});

test("theme toggles dark to light to dark and persists each value", () => {
    const values: string[] = [];
    const storage = { setItem: (_key: string, value: string) => values.push(value) };
    assert.equal(theme.nextTheme("dark", storage), "light");
    assert.equal(theme.nextTheme("light", storage), "dark");
    assert.deepEqual(values, ["light", "dark"]);
});

const users = [
    { path: "/home", role: "Customer" },
    { path: "/tables", role: "Staff" },
    { path: "/dashboard", role: "Admin" },
];

for (const { path: route, role } of users) {
    test(`${role} layout renders the dark-default theme toggle`, () => {
        const user = { user_id: `${role}-1`, role: { role_name: role } };
        const authValue = { user, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} };
        const markup = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [route] },
            createElement(auth.AuthContext.Provider, { value: authValue }, createElement(app.App)),
        ));
        assert.match(markup, /<button[^>]*aria-label="Switch to light mode"[^>]*aria-pressed="false"/);
    });
}

test("logged-out public customer page renders the theme toggle", () => {
    const authValue = { user: null, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} };
    const markup = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ["/home"] },
        createElement(auth.AuthContext.Provider, { value: authValue }, createElement(app.App)),
    ));
    assert.match(markup, /<button[^>]*aria-label="Switch to light mode"[^>]*aria-pressed="false"/);
});
