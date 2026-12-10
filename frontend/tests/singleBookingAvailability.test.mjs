import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const availability = await vite.ssrLoadModule("/src/combinedAvailability.ts");
const options = await vite.ssrLoadModule("/src/components/BookingResourceOptions.tsx").catch(() => ({}));
test.after(async () => { await vite.close(); });

test("room booking options render booked rooms disabled and labeled beside selectable rooms", () => {
    const markup = renderToStaticMarkup(createElement(options.BookingResourceOptions, {
        kind: "room", selectedId: "2", unavailableIds: [1],
        items: [{ room_id: 1, room_number: "101", room_type: "Deluxe", price_per_night: 1000 }, { room_id: 2, room_number: "102", room_type: "Suite", price_per_night: 2000 }],
    }));

    assert.match(markup, /value="1" disabled="">Room 101 · Deluxe · ₱1,000\/night · Booked for these dates/);
    assert.match(markup, /value="2">Room 102 · Suite · ₱2,000\/night/);
});

test("table booking options render booked tables disabled and labeled beside selectable tables", () => {
    const markup = renderToStaticMarkup(createElement(options.BookingResourceOptions, {
        kind: "table", selectedId: "2", unavailableIds: [1],
        items: [{ table_id: 1, table_number: "4", capacity: 4 }, { table_id: 2, table_number: "5", capacity: 6 }],
    }));

    assert.match(markup, /value="1" disabled="">Table 4 · seats 4 · Booked for this time/);
    assert.match(markup, /value="2">Table 5 · seats 6/);
});

test("date-based availability can clear a newly unavailable selection and a fetch failure stays non-blocking", async () => {
    const checker = availability.createAvailabilityChecker(async () => ({ unavailableRoomIds: [1], unavailableTableIds: [] }));
    const result = await checker.check({ check_in_date: "2026-12-12", check_out_date: "2026-12-14" });
    const selection = availability.resolveAvailability({ selectedId: "1", kind: "room", result });
    assert.equal(selection.selectedId, "");

    const failed = availability.createAvailabilityChecker(async () => { throw new Error("offline"); });
    const failedState = await failed.check({ check_in_date: "2026-12-12", check_out_date: "2026-12-14" });
    assert.equal(availability.canContinue(true, failedState), true);
});
