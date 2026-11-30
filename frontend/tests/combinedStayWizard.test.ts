import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { createServer } from "vite";
import { getNightCountLabel } from "../src/reservationStats.ts";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const wizard = await vite.ssrLoadModule("/src/components/CombinedStayWizard.tsx");
const customerWizard = await vite.ssrLoadModule("/src/combinedWizardSteps.ts");
test.after(async () => { await vite.close(); });

const completeForm = {
    room_id: "12",
    check_in_date: "2026-12-01",
    check_out_date: "2026-12-03",
    table_id: "5",
    reservation_date: "2026-12-02",
    start_time: "18:00",
    end_time: "19:00",
};

test("wizard gates progress on required room and table selections", () => {
    const now = new Date("2026-11-30T04:00:00.000Z");
    assert.equal(wizard.getWizardStepError(1, { ...completeForm, room_id: "" }, false, undefined, now), "Choose a room.");
    assert.equal(wizard.getWizardStepError(2, { ...completeForm, table_id: "" }, false, undefined, now), "Choose a table.");
    assert.equal(wizard.getWizardStepError(1, completeForm, false, undefined, now), "");
    assert.equal(wizard.getWizardStepError(2, completeForm, false, undefined, now), "");
});

test("wizard rejects checkout on check-in and end time at or before start", () => {
    const now = new Date("2026-11-30T04:00:00.000Z");
    assert.equal(wizard.getWizardStepError(1, { ...completeForm, check_out_date: completeForm.check_in_date }, false, undefined, now), "Check-out must be at least one day after check-in.");
    assert.equal(wizard.getWizardStepError(2, { ...completeForm, end_time: "18:00" }, false, undefined, now), "End time must be after start time.");
});

test("wizard enforces dining dates within the inclusive stay range", () => {
    const now = new Date("2026-11-30T04:00:00.000Z");
    assert.equal(wizard.getWizardStepError(2, { ...completeForm, reservation_date: "2026-11-30" }, false, undefined, now), "Dining date must be within the hotel stay.");
    assert.equal(wizard.getWizardStepError(2, { ...completeForm, reservation_date: completeForm.check_out_date }, false, undefined, now), "");
});

test("Customer combined wizard step validation rejects invalid stay, dining date, and time", () => {
    const now = new Date("2026-11-30T04:00:00.000Z");
    const form = { roomId: "1", checkIn: "2026-12-01", checkOut: "2026-12-03", tableId: "2", date: "2026-12-02", startTime: "18:00", endTime: "19:00" };
    assert.equal(customerWizard.getCombinedWizardStepError("room", { ...form, checkOut: form.checkIn }, now), "Check-out must be at least one day after check-in.");
    assert.equal(customerWizard.getCombinedWizardStepError("table", { ...form, date: "2026-11-30" }, now), "Dining date must be within the hotel stay.");
    assert.equal(customerWizard.getCombinedWizardStepError("table", { ...form, endTime: "18:00" }, now), "End time must be after start time.");
    assert.equal(customerWizard.getCombinedWizardStepError("table", { ...form, date: form.checkOut }, now), "");
});

test("review displays the selected room and table", () => {
    const markup = renderToStaticMarkup(createElement(wizard.CombinedStayReview, {
        hotelName: "Harbor Hotel",
        guestName: "Ada Lovelace",
        guestEmail: "ada@example.test",
        roomType: "Deluxe",
        roomNumber: "12",
        checkIn: "2026-12-01",
        checkOut: "2026-12-03",
        pricePerNight: 5000,
        restaurantName: "Garden Bistro",
        tableNumber: "5",
        diningDate: "2026-12-02",
        startTime: "18:00",
        endTime: "19:00",
    }));

    assert.match(markup, /Harbor Hotel/);
    assert.match(markup, /ada@example\.test/);
    assert.match(markup, /Deluxe · Room 12/);
    assert.match(markup, /2 nights/);
    assert.match(markup, /₱5,000/);
    assert.match(markup, /₱10,000/);
    assert.match(markup, /Garden Bistro/);
    assert.match(markup, /Table 5/);
});

test("reservation duration uses singular night wording only for one night", () => {
    assert.equal(getNightCountLabel(1), "1 night");
    assert.equal(getNightCountLabel(2), "2 nights");
});
