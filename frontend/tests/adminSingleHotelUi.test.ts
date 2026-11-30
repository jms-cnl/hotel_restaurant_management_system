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

test("Admin branding renders StayEase while the hotel name remains Maison Valment", () => {
    const markup = renderToStaticMarkup(createElement(auth.AuthContext.Provider, { value: adminContext }, createElement(MemoryRouter, null,
        createElement(layout.AdminLayout, null, createElement(pages.AdminDashboard)),
    )));
    assert.match(markup, /StayEase/);
    assert.match(markup, /Maison Valment/);
    assert.doesNotMatch(markup, /Serenity/);
});

test("Admin Amenities omits Hotel summary and column while retaining name, description, and actions", () => {
    const sample = [{ amenity_id: 2, hotel_id: 1, name: "Pool", description: "Outdoor pool" }];
    const markup = renderToStaticMarkup(createElement("div", null,
        createElement(amenities.AdminAmenitiesSummary, { amenities: sample }),
        createElement(amenities.AdminAmenitiesTable, { amenities: sample, onEdit: () => {}, onDelete: () => {}, deletingId: null, saving: false }),
    ));
    assert.doesNotMatch(markup, /Hotel/);
    assert.match(markup, /Total Amenities/);
    assert.match(markup, /Name/);
    assert.match(markup, /Description/);
    assert.match(markup, /Actions/);
    assert.match(markup, /Pool/);
    assert.match(markup, /Outdoor pool/);
    assert.match(markup, /Edit/);
    assert.match(markup, /Delete/);
});
