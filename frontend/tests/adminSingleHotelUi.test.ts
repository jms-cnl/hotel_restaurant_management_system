import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const layout = await vite.ssrLoadModule("/src/components/AdminLayout.tsx");
const pages = await vite.ssrLoadModule("/src/components/AdminPages.tsx");
const amenities = await vite.ssrLoadModule("/src/components/AdminAmenitiesPage.tsx");
const auth = await vite.ssrLoadModule("/src/auth.tsx");
test.after(async () => { await vite.close(); });

const adminContext = { user: { user_id: 1, first_name: "Alex", last_name: "Admin", role: { role_name: "Admin" } }, loading: false, error: "", sessionWarning: false, login: async () => {}, register: async () => true, logout: async () => {}, updateProfile: async () => {} };

test("Admin branding renders the Maison Valment logo and no StayEase", () => {
    const markup = renderToStaticMarkup(createElement(auth.AuthContext.Provider, { value: adminContext }, createElement(MemoryRouter, null,
        createElement(layout.AdminLayout, null, createElement(pages.AdminDashboard)),
    )));
    assert.match(markup, /<a[^>]*class="customer-logo"[^>]*><span class="brand-logo"><svg class="brand-mark"[\s\S]*?<span class="brand-wordmark">Maison Valment<\/span>/);
    assert.doesNotMatch(markup, /StayEase/);
    assert.doesNotMatch(markup, /Serenity/);
});

test("Admin Amenities omits Hotel summary and column while retaining name, description, and actions", () => {
    const sample = [{ amenity_id: 2, hotel_id: 1, name: "Pool", description: "Outdoor pool" }];
    const markup = renderToStaticMarkup(createElement("div", null,
        createElement(amenities.AdminAmenitiesSummary, { amenities: sample }),
        createElement(amenities.AdminAmenitiesTable, { amenities: sample, onEdit: () => {}, onDelete: () => {}, deletingId: null, saving: false }),
    ));
    assert.doesNotMatch(markup, /Hotel/);
    assert.match(markup, /class="stat-tile-label">Amenities</);
    assert.match(markup, /Name/);
    assert.match(markup, /Description/);
    assert.match(markup, /Actions/);
    assert.match(markup, /Pool/);
    assert.match(markup, /Outdoor pool/);
    assert.match(markup, /Edit/);
    assert.match(markup, /Delete/);
});

test("Admin navbar shows exactly one notifications bell, in the actions area, and keeps Reports", () => {
    const markup = renderToStaticMarkup(createElement(auth.AuthContext.Provider, { value: adminContext }, createElement(MemoryRouter, null,
        createElement(layout.AdminLayout, null, "content"),
    )));
    const nav = markup.match(/<nav[^>]*aria-label="Admin navigation"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
    const actions = markup.match(/<div class="customer-nav-actions">([\s\S]*?)<\/header>/)?.[1] ?? "";
    assert.match(nav, /<a[^>]*href="\/reports"[^>]*>Reports<\/a>/);
    assert.doesNotMatch(nav, /\/notifications|Notifications|🔔/);
    assert.equal(markup.match(/aria-label="Notifications"/g)?.length, 1);
    assert.equal(markup.match(/href="\/notifications"/g)?.length, 1);
    const bell = actions.match(/<a[^>]*aria-label="Notifications"[^>]*>/)?.[0] ?? "";
    assert.match(bell, /class="customer-profile-link notification-link"/);
    assert.match(bell, /href="\/notifications"/);
});
