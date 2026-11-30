import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";

const source = (path: string) => readFile(new URL(path, import.meta.url), "utf8");
const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const wizard = await vite.ssrLoadModule("/src/components/CombinedStayWizard.tsx");
const customerData = await vite.ssrLoadModule("/src/customerData.ts");
test.after(async () => { await vite.close(); });
test("Staff combined wizard has a guest picker while Customer wizard remains separate", async () => {
    const [staffWizard, customerWizard] = await Promise.all([
        source("../src/components/CombinedStayWizard.tsx"),
        source("../src/components/CustomerCombinedBookings.tsx"),
    ]);
    const staffMarkup = renderToStaticMarkup(createElement(wizard.CombinedStayWizard, { user: { role: { role_name: "Staff" } }, onCreated() {} }));
    const customerMarkup = renderToStaticMarkup(createElement(wizard.CombinedStayWizard, { user: { role: { role_name: "Customer" } }, onCreated() {} }));
    assert.match(staffMarkup, /Guest/);
    assert.doesNotMatch(customerMarkup, /Search customers by name or email/);
    assert.match(staffWizard, /\/staff\/customers/);
    assert.doesNotMatch(customerWizard, /\/staff\/customers/);
});

test("guest search results can be selected and the selection gates submit", async () => {
    const page = await source("../src/components/CombinedStayWizard.tsx");
    assert.match(page, /full_name/);
    assert.match(page, /email/);
    assert.match(page, /selectedGuest/);
    assert.match(page, /disabled=\{[^}]*selectedGuest/);
    assert.match(page, /onClick=\{\(\) => setSelectedGuest\(guest\)\}/);
    assert.match(page, /\/staff\/customers\?q=\$\{encodeURIComponent\(guestQuery\)\}/);
    assert.equal(wizard.getWizardStepError(1, { room_id: "", check_in_date: "", check_out_date: "", table_id: "", reservation_date: "", start_time: "", end_time: "" }, true), "Choose a guest before continuing.");
    assert.equal(wizard.getWizardStepError(1, { room_id: "", check_in_date: "", check_out_date: "", table_id: "", reservation_date: "", start_time: "", end_time: "" }, true, "customer-1"), "");
});

test("combined wizard payload carries the selected guest id and review name", async () => {
    const [page, data] = await Promise.all([
        source("../src/components/CombinedStayWizard.tsx"),
        source("../src/customerData.ts"),
    ]);
    assert.match(page, /userId:\s*selectedGuest\.id/);
    assert.match(page, /guestName=\{selectedGuest/);
    assert.match(data, /user_id:\s*input\.userId/);
    const review = renderToStaticMarkup(createElement(wizard.CombinedStayReview, {
        hotelName: "Harbor Hotel", roomType: "Deluxe", roomNumber: "12", checkIn: "2026-12-01", checkOut: "2026-12-03",
        restaurantName: "Garden Bistro", tableNumber: "5", diningDate: "2026-12-02", startTime: "18:00", endTime: "19:00", guestName: "Ada Lovelace",
    }));
    assert.match(review, /Ada Lovelace/);
    const payload = customerData.buildCombinedBookingPayload({ userId: "customer-9", roomId: 12, checkIn: "2026-12-01", checkOut: "2026-12-03", tableId: 5, date: "2026-12-02", startTime: "18:00", endTime: "19:00" });
    assert.equal(payload.user_id, "customer-9");
});
