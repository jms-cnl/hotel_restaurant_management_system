import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import path from "node:path";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const availability = await vite.ssrLoadModule("/src/combinedAvailability.ts");
const steps = await vite.ssrLoadModule("/src/combinedWizardSteps.ts");
const staff = await vite.ssrLoadModule("/src/components/CombinedStayWizard.tsx");
test.after(async () => { await vite.close(); });

const form = { check_in_date: "2999-12-10", check_out_date: "2999-12-12", reservation_date: "2999-12-11", start_time: "18:00", end_time: "20:00" };
const rooms = [{ room_id: 1, room_number: "101", room_type: "Deluxe", price_per_night: 100, status: "Available" }, { room_id: 2, room_number: "102", room_type: "Suite", price_per_night: 200, status: "Available" }];
const tables = [{ table_id: 3, table_number: "4", capacity: 4, status: "Available", restaurant: { name: "Pirate Cove" } }];

test("Customer room options disable and label booked rooms; free rooms remain selectable", () => {
    const options = availability.getResourceAvailability(rooms, [1], "room");
    assert.deepEqual(options.map(item => [item.disabled, item.label]), [[true, "Booked for these dates"], [false, ""]]);
});

test("date changes issue fresh checks and stale responses cannot replace newer results", async () => {
    const pending = [];
    const checker = availability.createAvailabilityChecker((query) => new Promise(resolve => pending.push({ query, resolve })));
    const first = checker.check(form);
    const second = checker.check({ ...form, check_in_date: "2999-12-11" });
    pending[1].resolve({ unavailableRoomIds: [2], unavailableTableIds: [] });
    await second;
    pending[0].resolve({ unavailableRoomIds: [1], unavailableTableIds: [] });
    await first;
    assert.equal(pending.length, 2);
    assert.equal(pending[1].query.includes("check_in=2999-12-11"), true);
    assert.deepEqual(checker.state.unavailableRoomIds, [2]);
});

test("a 400 availability response keeps its message while other failures use the safe generic text", async () => {
    const badRange = availability.createAvailabilityChecker(async () => { throw Object.assign(new Error("Check-out must follow check-in."), { status: 400 }); });
    assert.equal((await badRange.check(form)).error, "Check-out must follow check-in.");
    const serverFailure = availability.createAvailabilityChecker(async () => { throw Object.assign(new Error("database details"), { status: 500 }); });
    assert.equal((await serverFailure.check(form)).error, "Couldn't check availability");
});

test("a newly booked selected room is cleared and cannot advance; failed checks remain non-blocking", async () => {
    const state = availability.resolveAvailability({ selectedId: "1", kind: "room", result: { unavailableRoomIds: [1], unavailableTableIds: [] } });
    assert.equal(state.selectedId, "");
    assert.equal(state.selectionMessage, "Your selected room is no longer available.");
    assert.equal(availability.canContinue(false, state), false);
    const failed = availability.resolveAvailability({ selectedId: "1", kind: "room", error: new Error("offline") });
    assert.equal(failed.error, "Couldn't check availability");
    assert.equal(availability.canContinue(true, failed), true);
});

test("a selected Staff table that becomes booked is cleared and blocks continuing", () => {
    const state = availability.resolveAvailability({ selectedId: "3", kind: "table", result: { unavailableRoomIds: [], unavailableTableIds: [3] } });
    assert.equal(state.selectedId, "");
    assert.equal(state.selectionMessage, "Your selected table is no longer available.");
    assert.equal(availability.canContinue(false, state), false);
});

test("Staff table options disable and label booked tables while free tables remain selectable", () => {
    const options = availability.getResourceAvailability(tables, [3], "table");
    assert.deepEqual(options.map(item => [item.disabled, item.label]), [[true, "Booked for this time"]]);
    assert.equal(availability.getResourceAvailability(tables, [], "table")[0].disabled, false);
});

test("Customer room step renders booked options disabled with the availability label", () => {
    const room = steps.createCombinedWizardSteps();
    const markup = renderToStaticMarkup(room.render({
        form: { roomId: "", checkIn: "2999-12-10", checkOut: "2999-12-12", tableId: "", date: "", startTime: "", endTime: "" },
        rooms, tables: [], availability: { ...availability.emptyAvailability, unavailableRoomIds: [1] }, update() {},
    }));
    assert.match(markup, /value="1" disabled="">Deluxe · ₱100\/night · Booked for these dates/);
    assert.match(markup, /value="2">Suite/);
});

test("Staff table step disables a booked table and displays its time label", () => {
    const markup = renderToStaticMarkup(createElement(staff.CombinedStayDiningStep, {
        restaurantIds: [1], tables: [{ ...tables[0], restaurant_id: 1 }], selectedRestaurantId: "1",
        form: { room_id: "1", check_in_date: "2999-12-10", check_out_date: "2999-12-12", table_id: "3", reservation_date: "2999-12-11", start_time: "18:00", end_time: "20:00" },
        bookingBounds: { today: "2999-12-01", currentTime: "12:00" }, diningDateBounds: { min: "2999-12-10", max: "2999-12-12" }, unavailableTableIds: [3], onFormChange() {}, onRestaurantChange() {},
    }));
    assert.match(markup, /disabled=""[^>]*name="table"/);
    assert.match(markup, /Booked for this time/);
});
