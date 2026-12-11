import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import path from "node:path";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const steps = await vite.ssrLoadModule("/src/combinedWizardSteps.ts");
const flow = await vite.ssrLoadModule("/src/customerCombinedPayment.ts");
test.after(async () => { await vite.close(); });

const emptyForm = { roomId: "", checkIn: "", checkOut: "", tableId: "", date: "", startTime: "", endTime: "", checkInTime: "14:00", checkOutTime: "12:00" };
const validForm = { roomId: "1", checkIn: "2999-12-10", checkOut: "2999-12-12", tableId: "2", date: "2999-12-11", startTime: "18:00", endTime: "19:00", checkInTime: "14:00", checkOutTime: "12:00" };

test("combined wizard steps advance Room → Table → Review and validate before continuing", () => {
    const room = steps.createCombinedWizardSteps();
    const table = room.next();
    const review = table.next();
    assert.deepEqual([room.id, table.id, review.id], ["room", "table", "review"]);
    assert.equal(room.canAdvance(emptyForm), false);
    assert.equal(steps.getCombinedWizardStepError("room", emptyForm), "Choose a room.");
    assert.equal(room.canAdvance(validForm), true);
    assert.equal(table.canAdvance({ ...validForm, tableId: "" }), false);
    assert.equal(table.canAdvance(validForm), true);
    assert.equal(review.previous().id, "table");
});

test("Review renders the chosen two-night room rate and restaurant details", () => {
    const review = steps.createCombinedWizardSteps().next().next();
    const markup = renderToStaticMarkup(review.render({
        form: validForm, user: { first_name: "Ada", last_name: "Lovelace", email: "ada@example.test" },
        rooms: [{ room_id: 1, room_type: "Deluxe", room_number: "101", price_per_night: 1000 }],
        tables: [{ table_id: 2, table_number: "5", restaurant: { name: "Garden Bistro" } }], update() {},
    }));
    assert.match(markup, /Ada Lovelace/);
    assert.match(markup, /ada@example\.test/);
    assert.match(markup, /2 nights × ₱1,000\/night/);
    assert.match(markup, /₱2,000 total/);
    assert.match(markup, /Garden Bistro · Table 5/);
});

test("Customer payment failure retains the Payment step and displays its error", () => {
    const payment = flow.customerCombinedPaymentFlow(flow.initialCustomerCombinedPaymentFlow, { type: "continue" });
    const failed = flow.customerCombinedPaymentFlow(payment, { type: "failure", error: "Payment failed. Try another card." });
    assert.equal(failed.step, "payment");
    assert.equal(failed.error, "Payment failed. Try another card.");
});
