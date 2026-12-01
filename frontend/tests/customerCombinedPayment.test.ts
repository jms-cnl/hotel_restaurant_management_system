import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";
import path from "node:path";

const vite = await createServer({ configFile: false, root: path.resolve(import.meta.dirname, ".."), optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
const flow = await vite.ssrLoadModule("/src/customerCombinedPayment.ts");
const staffWizard = await vite.ssrLoadModule("/src/components/CombinedStayWizard.tsx");
test.after(async () => { await vite.close(); });

const booking = { roomId: 4, checkIn: "2026-12-01", checkOut: "2026-12-03", tableId: 8, date: "2026-12-02", startTime: "18:00", endTime: "19:00" };

test("Customer combined wizard advances from Review to Payment and stays there after failure", () => {
    const payment = flow.customerCombinedPaymentFlow(flow.initialCustomerCombinedPaymentFlow, { type: "continue" });
    assert.deepEqual(payment, { step: "payment", error: "" });
    assert.deepEqual(flow.customerCombinedPaymentFlow(payment, { type: "failure", error: "Payment failed. Try another card." }), { step: "payment", error: "Payment failed. Try another card." });
    assert.deepEqual(flow.customerCombinedPaymentFlow(payment, { type: "back" }), { step: "review", error: "" });
});

test("Customer payment request contains mock result only; Staff base payload stays unpaid-compatible", () => {
    const payload = flow.buildCustomerCombinedPaymentPayload(booking, "success");
    assert.deepEqual(payload.mock_payment, { result: "success" });
    assert.equal(Object.keys(payload).some((key) => /card|cvc|expiry/i.test(key)), false);
    assert.equal(JSON.stringify(payload).includes("4000000000000002"), false);
    const staffPayload = staffWizard.buildCombinedWizardBookingPayload({ room_id: "4", check_in_date: booking.checkIn, check_out_date: booking.checkOut, table_id: "8", reservation_date: booking.date, start_time: booking.startTime, end_time: booking.endTime }, "staff-selected-customer");
    assert.equal(Object.hasOwn(staffPayload, "mock_payment"), false);
    assert.equal(staffPayload.user_id, "staff-selected-customer");
});
