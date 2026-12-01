import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const wizard = await vite.ssrLoadModule("/src/components/CombinedStayWizard.tsx");
test.after(async () => { await vite.close(); });
test("Staff combined wizard renders a guest picker while Customer wizard starts at room selection", () => {
    const staffMarkup = renderToStaticMarkup(createElement(wizard.CombinedStayWizard, { user: { role: { role_name: "Staff" } }, onCreated() {} }));
    const customerMarkup = renderToStaticMarkup(createElement(wizard.CombinedStayWizard, { user: { role: { role_name: "Customer" } }, onCreated() {} }));
    assert.match(staffMarkup, /Guest/);
    assert.doesNotMatch(customerMarkup, /Search customers by name or email/);
});

test("Staff wizard requires a selected guest before advancing", () => {
    assert.equal(wizard.getWizardStepError(1, { room_id: "", check_in_date: "", check_out_date: "", table_id: "", reservation_date: "", start_time: "", end_time: "" }, true), "Choose a guest before continuing.");
    assert.equal(wizard.getWizardStepError(1, { room_id: "", check_in_date: "", check_out_date: "", table_id: "", reservation_date: "", start_time: "", end_time: "" }, true, "customer-1"), "");
});

test("combined wizard payload includes the selected guest and omits mock payment", () => {
    const review = renderToStaticMarkup(createElement(wizard.CombinedStayReview, {
        hotelName: "Harbor Hotel", roomType: "Deluxe", roomNumber: "12", checkIn: "2026-12-01", checkOut: "2026-12-03",
        restaurantName: "Garden Bistro", tableNumber: "5", diningDate: "2026-12-02", startTime: "18:00", endTime: "19:00", guestName: "Ada Lovelace",
    }));
    assert.match(review, /Ada Lovelace/);
    const payload = wizard.buildCombinedWizardBookingPayload({ room_id: "12", check_in_date: "2026-12-01", check_out_date: "2026-12-03", table_id: "5", reservation_date: "2026-12-02", start_time: "18:00", end_time: "19:00" }, "customer-9");
    assert.equal(payload.user_id, "customer-9");
    assert.equal(Object.hasOwn(payload, "mock_payment"), false);
});
