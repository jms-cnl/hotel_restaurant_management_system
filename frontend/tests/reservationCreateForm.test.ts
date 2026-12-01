import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const { ReservationCreateForm } = await vite.ssrLoadModule("/src/components/ReservationCreateForm.tsx");
test.after(async () => { await vite.close(); });

for (const role of ["Staff", "Admin"]) {
    test(`${role} reservation form follows its role-specific availability`, () => {
        const markup = renderToStaticMarkup(createElement(ReservationCreateForm, {
            user: { user_id: 1, email: "manager@example.test", role: { role_name: role } },
            type: "HOTEL", setType: () => undefined, form: {}, setForm: () => undefined,
            rooms: [], tables: [], bookingBounds: { today: "2026-11-30", currentTime: "12:00" }, submit: () => undefined,
        }));
        if (role === "Staff") {
            assert.equal(markup, "");
        } else {
            assert.match(markup, /<form[^>]*class="form-panel reservation-form"/);
            assert.match(markup, /<button type="submit" class="combined-primary-button">Create reservation<\/button>/);
        }
    });
}
