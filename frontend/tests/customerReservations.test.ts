import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";

process.env.VITE_API_BASE_URL = "/api";
const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const componentModule = await vite.ssrLoadModule("/src/components/CustomerReservations.tsx");
const combinedComponentModule = await vite.ssrLoadModule("/src/components/CustomerCombinedBookings.tsx");
const customerData = await vite.ssrLoadModule("/src/customerData.ts");
test.after(async () => { await vite.close(); });

test("Customer combined reservation dining time renders without seconds", () => {
    assert.equal(typeof componentModule.CombinedDiningTime, "function");
    const markup = renderToStaticMarkup(createElement(componentModule.CombinedDiningTime, {
        startTime: "13:06:00",
        endTime: "15:08:00",
    }));
    assert.match(markup, /1:06 PM – 3:08 PM/);
    assert.doesNotMatch(markup, /13:06:00|15:08:00/);
});

test("Customer Dining reservation and Combined booking cards render 12-hour times (H124)", () => {
    const dining = renderToStaticMarkup(createElement(componentModule.CustomerDiningTime, { startTime: "18:00:00", endTime: "20:00:00" }));
    const combined = renderToStaticMarkup(createElement(combinedComponentModule.CombinedBookingDiningTime, { date: "2026-12-02", startTime: "18:00:00", endTime: "20:00:00" }));
    assert.match(dining, /6:00 PM – 8:00 PM/);
    assert.match(combined, /6:00 PM – 8:00 PM/);
    assert.doesNotMatch(`${dining}${combined}`, /18:00:00|20:00:00/);
});

test("Customer combined reservation dining time handles missing and invalid values", () => {
    const missingStart = renderToStaticMarkup(createElement(componentModule.CombinedDiningTime, { endTime: "invalid" }));
    const invalidEnd = renderToStaticMarkup(createElement(componentModule.CombinedDiningTime, {
        startTime: "14:00:00",
        endTime: "25:00:00",
    }));

    assert.match(missingStart, /—/);
    assert.match(invalidEnd, /2:00 PM/);
    assert.doesNotMatch(invalidEnd, /–—/);
});

test("Customer Hotel and Dining lists include combined children and tag their parent booking", () => {
    const items = [
        { reservation_id: 1, reservation_type: "HOTEL", status: "Confirmed", combined_booking_id: null },
        { reservation_id: 2, reservation_type: "HOTEL", status: "Confirmed", combined_booking_id: 42 },
        { reservation_id: 3, reservation_type: "RESTAURANT", status: "Confirmed", combined_booking_id: 42 },
    ];
    assert.deepEqual(customerData.customerReservationsForCategory(items, "HOTEL", "all").map((item: { reservation_id: number }) => item.reservation_id), [1, 2]);
    assert.deepEqual(customerData.customerReservationsForCategory(items, "RESTAURANT", "all").map((item: { reservation_id: number }) => item.reservation_id), [3]);
    const tag = renderToStaticMarkup(createElement(componentModule.CombinedBookingTag, { bookingId: 42 }));
    assert.match(tag, /Part of combined #42/);
});
